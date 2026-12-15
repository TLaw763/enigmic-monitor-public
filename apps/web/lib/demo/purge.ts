import { inArray, lte } from "drizzle-orm";
import { db } from "@/lib/db";
import { demoVisitorSites, sites } from "@/lib/db/schema";

/**
 * Delete expired visitor sites; runs, findings and uptime rows go with them
 * (ON DELETE CASCADE), and so does the demo_visitor_sites row.
 */
export async function purgeExpiredVisitorSites(): Promise<number> {
  const expired = await db
    .select({ siteId: demoVisitorSites.siteId })
    .from(demoVisitorSites)
    .where(lte(demoVisitorSites.expiresAt, new Date()));
  if (expired.length === 0) return 0;
  await db.delete(sites).where(
    inArray(
      sites.id,
      expired.map((r) => r.siteId),
    ),
  );
  return expired.length;
}
