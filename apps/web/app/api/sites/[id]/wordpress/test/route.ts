import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { sites } from "@/lib/db/schema";
import { normalizeAuditUrl } from "@/lib/audit-insights";
import { checkWordPressPluginHealth } from "@/lib/workers/wordpress-audit-worker";
import {
  authErrorResponse,
  requireSiteAccess,
  requireUserId,
} from "@/lib/auth/access";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await requireUserId();
    const { id } = await params;
    await requireSiteAccess(userId, id);
    const body = await request.json().catch(() => ({}));
    const testKey =
      typeof body.apiKey === "string" && body.apiKey.trim()
        ? body.apiKey.trim()
        : null;

    const site = await db.query.sites.findFirst({
      where: eq(sites.id, id),
    });

    if (!site) {
      return NextResponse.json({ error: "Site not found" }, { status: 404 });
    }

    if (site.platform !== "wordpress") {
      return NextResponse.json(
        {
          error:
            "WordPress plugin connection is only available for WordPress sites",
        },
        { status: 400 },
      );
    }

    const apiKey = testKey ?? site.wordpressAuditKey;
    if (!apiKey) {
      return NextResponse.json(
        { error: "Add an Enigmic Audit Helper API key first" },
        { status: 400 },
      );
    }

    try {
      const health = await checkWordPressPluginHealth(
        normalizeAuditUrl(site.baseUrl),
        apiKey,
      );

      return NextResponse.json({
        ok: true,
        health,
        endpoints: {
          health: `${normalizeAuditUrl(site.baseUrl)}/wp-json/enigmic/v1/health`,
          audit: `${normalizeAuditUrl(site.baseUrl)}/wp-json/enigmic/v1/audit`,
        },
      });
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        },
        { status: 502 },
      );
    }
  } catch (error) {
    return authErrorResponse(error);
  }
}
