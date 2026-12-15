import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { vulnerabilityAlerts } from "@/lib/db/schema";
import type { AlertSeverity } from "@/lib/security/types";
import { SEVERITY_RANK } from "@/lib/security/types";

export interface OpenAlertSummary {
  count: number;
  worst: AlertSeverity;
}

export async function openAlertSummaries(
  siteIds: string[],
): Promise<Map<string, OpenAlertSummary>> {
  const summaries = new Map<string, OpenAlertSummary>();
  if (siteIds.length === 0) return summaries;

  const rows = await db
    .select({
      siteId: vulnerabilityAlerts.siteId,
      severity: vulnerabilityAlerts.severity,
      count: sql<number>`count(*)::int`,
    })
    .from(vulnerabilityAlerts)
    .where(
      and(
        inArray(vulnerabilityAlerts.siteId, siteIds),
        isNull(vulnerabilityAlerts.resolvedAt),
        isNull(vulnerabilityAlerts.dismissedAt),
      ),
    )
    .groupBy(vulnerabilityAlerts.siteId, vulnerabilityAlerts.severity);

  for (const row of rows) {
    const current = summaries.get(row.siteId);
    summaries.set(row.siteId, {
      count: (current?.count ?? 0) + row.count,
      worst:
        current && SEVERITY_RANK[current.worst] <= SEVERITY_RANK[row.severity]
          ? current.worst
          : row.severity,
    });
  }
  return summaries;
}

export async function siteAlerts(siteId: string) {
  const alerts = await db.query.vulnerabilityAlerts.findMany({
    where: eq(vulnerabilityAlerts.siteId, siteId),
    orderBy: [desc(vulnerabilityAlerts.lastSeenAt)],
    limit: 200,
  });

  const bySeverity = (a: (typeof alerts)[number], b: (typeof alerts)[number]) =>
    Number(b.activelyExploited) - Number(a.activelyExploited) ||
    SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
    (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0);

  const open = alerts
    .filter((alert) => alert.resolvedAt == null && alert.dismissedAt == null)
    .sort(bySeverity);
  // Reviewed and judged not applicable, while the advisory is still current.
  const reviewed = alerts
    .filter((alert) => alert.resolvedAt == null && alert.dismissedAt != null)
    .sort(bySeverity);
  const resolved = alerts
    .filter((alert) => alert.resolvedAt != null)
    .sort((a, b) => b.resolvedAt!.getTime() - a.resolvedAt!.getTime())
    .slice(0, 10);

  return { open, reviewed, resolved };
}
