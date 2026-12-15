import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { SiteListActions } from "@/components/site-list-actions";
import { SiteAuditScoreChip } from "@/components/site-audit-score-chip";
import { PlatformIcon } from "@/components/platform-icon";
import { ALERT_BADGE_VARIANT } from "@/components/vulnerability-alerts";
import { isInProgressAuditRun } from "@/lib/stale-audit-runs";
import { uptimePercent, formatUrl } from "@/lib/utils";
import type { OpenAlertSummary } from "@/lib/security/queries";
import type { listAccessibleSitesEnriched } from "@/lib/auth/site-queries";

export type EnrichedSite = Awaited<
  ReturnType<typeof listAccessibleSitesEnriched>
>[number];

export function SiteCard({
  site,
  alertSummary,
  canRun = true,
}: {
  site: EnrichedSite;
  alertSummary?: OpenAlertSummary;
  /** False for the public demo's read-only showcase sites. */
  canRun?: boolean;
}) {
  const latestCompletedRun = site.auditRuns.find(
    (run) => run.status === "completed",
  );
  const activeRun = site.auditRuns.find((run) => isInProgressAuditRun(run));
  const latestUptime = site.uptimeChecks[0];
  const upPct = uptimePercent(site.uptimeChecks);

  return (
    <Card className="gap-3 transition-colors hover:bg-accent">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <Link href={`/sites/${site.id}`} className="min-w-0 flex-1">
            <CardTitle className="flex items-center gap-2 text-xl hover:underline">
              <PlatformIcon platform={site.platform} className="h-5 w-5" />
              {site.name}
            </CardTitle>
            <CardDescription>
              {site.clientName} · {formatUrl(site.baseUrl)}
            </CardDescription>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <SiteListActions
              siteId={site.id}
              latestCompletedRunId={latestCompletedRun?.id ?? null}
              canRun={canRun}
            />
            {latestUptime && (
              <Badge variant={latestUptime.isUp ? "success" : "blocker"}>
                {latestUptime.isUp ? "Up" : "Down"}
              </Badge>
            )}
            {alertSummary && (
              <Link href={`/sites/${site.id}`}>
                <Badge variant={ALERT_BADGE_VARIANT[alertSummary.worst]}>
                  {`${alertSummary.count} ${alertSummary.count === 1 ? "vulnerability" : "vulnerabilities"}`}
                </Badge>
              </Link>
            )}
            {activeRun && (
              <Badge variant="outline">
                {activeRun.status === "pending" ? "Queued" : "Running"}
              </Badge>
            )}
            {latestCompletedRun && (
              <SiteAuditScoreChip
                meta={latestCompletedRun.meta as Record<string, unknown> | null}
                blockerCount={latestCompletedRun.blockerCount}
                highCount={latestCompletedRun.highCount}
                mediumCount={latestCompletedRun.mediumCount}
              />
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <Link
          href={`/sites/${site.id}`}
          className="flex flex-wrap gap-6 text-sm text-muted-foreground"
        >
          <span>Uptime: {upPct}%</span>
          {latestCompletedRun?.finishedAt && (
            <span>
              Last audit:{" "}
              {formatDistanceToNow(latestCompletedRun.finishedAt, {
                addSuffix: true,
              })}
            </span>
          )}
          {latestCompletedRun?.pagesChecked != null && (
            <span>{latestCompletedRun.pagesChecked} pages checked</span>
          )}
        </Link>
      </CardContent>
    </Card>
  );
}
