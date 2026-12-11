import { desc, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditRuns, sites, uptimeChecks } from "@/lib/db/schema";
import { getAccessibleSiteIds } from "@/lib/auth/access";

export async function listAccessibleSitesEnriched(userId: string) {
  const ids = await getAccessibleSiteIds(userId);
  if (ids.length === 0) return [];

  return db.query.sites.findMany({
    where: inArray(sites.id, ids),
    orderBy: [desc(sites.createdAt)],
    with: {
      auditRuns: {
        orderBy: [desc(auditRuns.createdAt)],
        limit: 10,
      },
      uptimeChecks: {
        orderBy: [desc(uptimeChecks.checkedAt)],
        limit: 30,
      },
    },
  });
}
