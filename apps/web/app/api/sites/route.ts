import { NextResponse } from "next/server";
import { desc, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { sites, auditRuns, uptimeChecks } from "@/lib/db/schema";
import { createSiteSchema } from "@/lib/types";
import { normalizeAuditUrl } from "@/lib/audit-insights";
import { uptimePercent } from "@/lib/utils";
import { requireGroupInTeam } from "@/lib/groups";
import {
  authErrorResponse,
  getAccessibleSiteIds,
  getPrimaryMembership,
  requireTeamOwner,
  requireUserId,
} from "@/lib/auth/access";

export async function GET() {
  try {
    const userId = await requireUserId();
    const ids = await getAccessibleSiteIds(userId);
    if (ids.length === 0) {
      return NextResponse.json([]);
    }

    const allSites = await db.query.sites.findMany({
      where: inArray(sites.id, ids),
      orderBy: [desc(sites.createdAt)],
      with: {
        auditRuns: {
          orderBy: [desc(auditRuns.createdAt)],
          limit: 1,
        },
        uptimeChecks: {
          orderBy: [desc(uptimeChecks.checkedAt)],
          limit: 30,
        },
      },
    });

    const enriched = allSites.map((site) => {
      const latestRun = site.auditRuns[0];
      const latestUptime = site.uptimeChecks[0];
      return {
        ...site,
        latestRun,
        uptimePercent: uptimePercent(site.uptimeChecks),
        isUp: latestUptime?.isUp ?? null,
      };
    });

    return NextResponse.json(enriched);
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
    const membership = await getPrimaryMembership(userId);
    if (!membership) {
      return NextResponse.json({ error: "No workspace" }, { status: 403 });
    }
    await requireTeamOwner(userId, membership.teamId);

    const body = await request.json();
    const parsed = createSiteSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 },
      );
    }

    const data = parsed.data;
    await requireGroupInTeam(membership.teamId, data.groupId);
    const baseUrl = normalizeAuditUrl(data.baseUrl.replace(/\/$/, ""));
    const [site] = await db
      .insert(sites)
      .values({
        teamId: membership.teamId,
        groupId: data.groupId ?? null,
        name: data.name,
        clientName: data.clientName,
        baseUrl,
        stagingUrl: data.stagingUrl?.replace(/\/$/, "") || null,
        maxPages: data.maxPages,
        jsBudgetKb: data.jsBudgetKb,
        browserMode: data.browserMode,
        lighthousePages: data.lighthousePages,
        platform: data.platform,
        sitemapUrl: data.sitemapUrl?.replace(/\/$/, "") || null,
        auditExcludePaths: data.auditExcludePaths?.trim() || null,
        wordpressAuditKey: data.wordpressAuditKey?.trim() || null,
        vercelProject: data.vercelProject?.trim() || null,
        auditCron: data.auditCron,
        auditsEnabled: data.auditsEnabled,
        uptimeCron: data.uptimeCron,
        enabled: data.enabled,
      })
      .returning();

    return NextResponse.json(site, { status: 201 });
  } catch (error) {
    return authErrorResponse(error);
  }
}
