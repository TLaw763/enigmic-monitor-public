import { NextResponse } from "next/server";
import { and, eq, lt, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { demoVisitorSites, sites } from "@/lib/db/schema";
import { DEMO_LIMITS, isDemoMode } from "./config";
import { getDemoSessionId } from "./session";
import { assertPublicUrl, UnsafeUrlError } from "./public-url";

/**
 * Demo mode: a visitor may only run checks on their own site, within its
 * limits, and only while its URL still resolves to public addresses.
 * Counts the run when allowed. Returns a response to send back when not;
 * null (also outside demo mode) to go ahead.
 */
export async function demoRunGuard(
  siteId: string,
  kind: "audit" | "uptime",
): Promise<NextResponse | null> {
  if (!isDemoMode()) return null;

  const sessionId = await getDemoSessionId();
  const row = sessionId
    ? await db.query.demoVisitorSites.findFirst({
        where: and(
          eq(demoVisitorSites.siteId, siteId),
          eq(demoVisitorSites.sessionId, sessionId),
        ),
      })
    : null;
  if (!row || row.expiresAt <= new Date()) {
    return NextResponse.json(
      {
        error:
          "Demo sites refresh on their own schedule. Add your own site to run checks.",
      },
      { status: 403 },
    );
  }

  const site = await db.query.sites.findFirst({
    where: eq(sites.id, siteId),
    columns: { baseUrl: true },
  });
  if (!site) {
    return NextResponse.json({ error: "Site not found" }, { status: 404 });
  }
  try {
    await assertPublicUrl(site.baseUrl);
  } catch (err) {
    const message =
      err instanceof UnsafeUrlError ? err.message : "URL check failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  // Count atomically so parallel clicks can't go over the limit.
  const updated =
    kind === "audit"
      ? await db
          .update(demoVisitorSites)
          .set({ auditsUsed: sql`${demoVisitorSites.auditsUsed} + 1` })
          .where(
            and(
              eq(demoVisitorSites.siteId, siteId),
              lt(demoVisitorSites.auditsUsed, DEMO_LIMITS.auditsPerSite),
            ),
          )
          .returning({ siteId: demoVisitorSites.siteId })
      : await db
          .update(demoVisitorSites)
          .set({
            uptimeChecksUsed: sql`${demoVisitorSites.uptimeChecksUsed} + 1`,
          })
          .where(
            and(
              eq(demoVisitorSites.siteId, siteId),
              lt(
                demoVisitorSites.uptimeChecksUsed,
                DEMO_LIMITS.uptimeChecksPerSite,
              ),
            ),
          )
          .returning({ siteId: demoVisitorSites.siteId });

  if (updated.length === 0) {
    const limit =
      kind === "audit"
        ? `${DEMO_LIMITS.auditsPerSite} audits`
        : `${DEMO_LIMITS.uptimeChecksPerSite} uptime checks`;
    return NextResponse.json(
      { error: `The demo allows ${limit} per site.` },
      { status: 429 },
    );
  }
  return null;
}
