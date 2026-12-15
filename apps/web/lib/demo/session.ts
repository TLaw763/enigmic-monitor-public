import { createHash } from "crypto";
import { cookies } from "next/headers";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { demoVisitorSites, sites } from "@/lib/db/schema";
export { purgeExpiredVisitorSites } from "./purge";
import { DEFAULT_TEAM_ID } from "@/lib/auth/constants";
import { DEMO_SESSION_COOKIE } from "./config";

/** The visitor's session id from their cookie, or null before they add a site. */
export async function getDemoSessionId(): Promise<string | null> {
  const value = (await cookies()).get(DEMO_SESSION_COOKIE)?.value;
  return value && /^[a-f0-9]{48}$/.test(value) ? value : null;
}

export function hashIp(ip: string | null): string | null {
  if (!ip) return null;
  return createHash("sha256")
    .update(`${process.env.AUTH_SECRET ?? ""}:${ip}`)
    .digest("hex")
    .slice(0, 32);
}

/** Showcase sites: every demo-team site no visitor owns. */
export async function getShowcaseSiteIds(): Promise<string[]> {
  const rows = await db
    .select({ id: sites.id })
    .from(sites)
    .leftJoin(demoVisitorSites, eq(demoVisitorSites.siteId, sites.id))
    .where(and(eq(sites.teamId, DEFAULT_TEAM_ID), isNull(demoVisitorSites.siteId)));
  return rows.map((r) => r.id);
}

/** The current visitor's live site, if they have one. */
export async function getVisitorSite(sessionId: string | null) {
  if (!sessionId) return null;
  const row = await db.query.demoVisitorSites.findFirst({
    where: and(
      eq(demoVisitorSites.sessionId, sessionId),
      gt(demoVisitorSites.expiresAt, new Date()),
    ),
  });
  return row ?? null;
}

export async function isVisitorOwnedSite(siteId: string): Promise<boolean> {
  const row = await db.query.demoVisitorSites.findFirst({
    where: eq(demoVisitorSites.siteId, siteId),
    columns: { siteId: true },
  });
  return Boolean(row);
}

export async function countActiveVisitorSites(): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(demoVisitorSites)
    .where(gt(demoVisitorSites.expiresAt, new Date()));
  return row?.n ?? 0;
}

const recentCreations = new Map<string, number[]>();

/**
 * Per-IP limit on adding sites, kept in memory (the demo runs one web
 * process). Not in the database: removing a site deletes its row, which
 * would reset a count kept there.
 */
export function takeSiteCreationSlot(
  ipHash: string | null,
  limit: number,
  windowMs: number,
): boolean {
  const key = ipHash ?? "unknown";
  const now = Date.now();
  const recent = (recentCreations.get(key) ?? []).filter(
    (t) => now - t < windowMs,
  );
  if (recent.length >= limit) {
    recentCreations.set(key, recent);
    return false;
  }
  recent.push(now);
  recentCreations.set(key, recent);
  if (recentCreations.size > 5000) {
    for (const [k, times] of recentCreations) {
      if (times.every((t) => now - t >= windowMs)) recentCreations.delete(k);
    }
  }
  return true;
}
