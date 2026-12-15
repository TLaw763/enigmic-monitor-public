/**
 * Public demo mode (DEMO_MODE=true): a separate instance with its own database
 * and Redis db, no sign-in, a read-only set of showcase sites, and one
 * short-lived site per visitor. See docs/DEPLOY-DEMO.md.
 */

export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "true";
}

/** The seeded read-only viewer every demo visitor acts as (a workspace member, never an owner). */
export const DEMO_VIEWER_USER_ID = "00000000-0000-4000-8000-00000000d3e0";
export const DEMO_VIEWER_EMAIL = "demo-viewer@monitor-demo.invalid";

/** Session cookie (no Max-Age): the browser drops it when it closes. */
export const DEMO_SESSION_COOKIE = "monitor_demo_session";

export const DEMO_LIMITS = {
  /** A visitor site is deleted this long after it was added. */
  visitorSiteTtlMs: 2 * 60 * 60 * 1000,
  /** Audits per visitor site, the first one included. */
  auditsPerSite: 3,
  /** Manual uptime checks per visitor site. */
  uptimeChecksPerSite: 10,
  /** Sites one IP address may add per hour. */
  sitesPerIpPerHour: 3,
  /** Visitor sites alive at once across everyone. */
  maxActiveVisitorSites: 20,
  maxPages: 10,
  lighthousePages: 1,
} as const;

/**
 * Refuse to start a demo process pointed at the production data: the demo
 * must have its own database and its own Redis db (BullMQ queue names are
 * the same in both instances).
 */
export function assertDemoEnvironment(): void {
  if (!isDemoMode()) return;
  const dbUrl = process.env.DATABASE_URL ?? "";
  const dbName = dbUrl.split("?")[0].split("/").pop() ?? "";
  if (!dbName || dbName === "enigmic_monitor") {
    throw new Error(
      "DEMO_MODE needs its own database (DATABASE_URL must not point at enigmic_monitor)",
    );
  }
  const redisUrl = process.env.REDIS_URL ?? "";
  const redisDb = Number(new URL(redisUrl || "redis://x").pathname.slice(1));
  if (!redisUrl || !Number.isInteger(redisDb) || redisDb < 1) {
    throw new Error(
      "DEMO_MODE needs its own Redis db (REDIS_URL must end in /1 or higher)",
    );
  }
}
