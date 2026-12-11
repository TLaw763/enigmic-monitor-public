import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { sites } from "@/lib/db/schema";
import { updateSiteSchema } from "@/lib/types";
import { normalizeAuditUrl } from "@/lib/audit-insights";
import { requireGroupInTeam } from "@/lib/groups";
import { isSameSite } from "@/lib/same-site";
import {
  authErrorResponse,
  getPrimaryMembership,
  isTeamOwner,
  requirePrimaryMembership,
  requireSiteAccess,
  requireTeamOwner,
  requireUserId,
} from "@/lib/auth/access";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await requireUserId();
    const { id } = await params;
    await requireSiteAccess(userId, id);

    const site = await db.query.sites.findFirst({
      where: eq(sites.id, id),
    });

    if (!site) {
      return NextResponse.json({ error: "Site not found" }, { status: 404 });
    }

    const { wordpressAuditKey, ...safeSite } = site;
    return NextResponse.json({
      ...safeSite,
      wordpressAuditKeyConfigured: Boolean(wordpressAuditKey),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await requireUserId();
    const { id } = await params;
    await requireSiteAccess(userId, id);

    const body = await request.json();
    const parsed = updateSiteSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 },
      );
    }

    // zod 4's partial() still fills .default()s, so keep only the fields the
    // request sent; otherwise a save resets e.g. enabled / auditsEnabled.
    const data = Object.fromEntries(
      Object.entries(parsed.data).filter(([key]) => key in body),
    ) as typeof parsed.data;
    const { wordpressAuditKey, ...rest } = data;

    // The stored WordPress audit key is sent to the site's address, so only
    // an owner may point the site at a different host.
    if (data.baseUrl !== undefined) {
      const current = await db.query.sites.findFirst({
        where: eq(sites.id, id),
        columns: { baseUrl: true },
      });
      if (!current) {
        return NextResponse.json({ error: "Site not found" }, { status: 404 });
      }
      if (!isSameSite(current.baseUrl, normalizeAuditUrl(data.baseUrl))) {
        const membership = await requirePrimaryMembership(userId);
        if (!(await isTeamOwner(userId, membership.teamId))) {
          return NextResponse.json(
            { error: "Only a workspace owner can change a site's address" },
            { status: 403 },
          );
        }
      }
    }

    if (data.groupId !== undefined) {
      const membership = await requirePrimaryMembership(userId);
      await requireTeamOwner(userId, membership.teamId);
      await requireGroupInTeam(membership.teamId, data.groupId);
    }

    const [site] = await db
      .update(sites)
      .set({
        ...rest,
        baseUrl: data.baseUrl
          ? normalizeAuditUrl(data.baseUrl.replace(/\/$/, ""))
          : undefined,
        stagingUrl: data.stagingUrl?.replace(/\/$/, "") || undefined,
        sitemapUrl:
          data.sitemapUrl !== undefined
            ? data.sitemapUrl.replace(/\/$/, "") || null
            : undefined,
        auditExcludePaths:
          data.auditExcludePaths !== undefined
            ? data.auditExcludePaths.trim() || null
            : undefined,
        vercelProject:
          data.vercelProject !== undefined
            ? data.vercelProject.trim() || null
            : undefined,
        wordpressAuditKey:
          wordpressAuditKey !== undefined
            ? wordpressAuditKey.trim() || null
            : undefined,
        updatedAt: new Date(),
      })
      .where(eq(sites.id, id))
      .returning();

    if (!site) {
      return NextResponse.json({ error: "Site not found" }, { status: 404 });
    }

    const { wordpressAuditKey: savedKey, ...safeSite } = site;
    return NextResponse.json({
      ...safeSite,
      wordpressAuditKeyConfigured: Boolean(savedKey),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await requireUserId();
    const membership = await getPrimaryMembership(userId);
    if (!membership) {
      return NextResponse.json({ error: "No workspace" }, { status: 403 });
    }
    await requireTeamOwner(userId, membership.teamId);

    const { id } = await params;
    await requireSiteAccess(userId, id);

    await db.delete(sites).where(eq(sites.id, id));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return authErrorResponse(error);
  }
}
