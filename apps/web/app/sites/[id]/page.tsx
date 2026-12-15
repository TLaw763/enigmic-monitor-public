import Link from "next/link";
import { notFound } from "next/navigation";
import { format } from "date-fns";
import { eq, desc } from "drizzle-orm";
import { db } from "@/lib/db";
import { sites, auditRuns, uptimeChecks } from "@/lib/db/schema";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FindingsList } from "@/components/findings-list";
import { PerfTrendChart } from "@/components/perf-trend-chart";
import { UptimeChart } from "@/components/uptime-chart";
import { RunAuditButton } from "@/components/run-audit-button";
import { RunUptimeButton } from "@/components/run-uptime-button";
import { ExportReportButtons } from "@/components/export-report-buttons";
import { AuditSection } from "@/components/audit-section";
import { getRunDiff, getRecentUptime } from "@/lib/db/queries";
import { resolveOverallScore } from "@/lib/audit-insights";
import { scoreToGrade } from "@/lib/audit-report";
import { platformLabel } from "@/components/platform-select";
import { PlatformIcon } from "@/components/platform-icon";
import { uptimePercent } from "@/lib/utils";
import { markStaleAuditRuns } from "@/lib/stale-audit-runs.server";
import type { AuditRunRecord } from "@/lib/types";
import { auth } from "@/auth";
import { isTeamOwner, requireSiteAccess } from "@/lib/auth/access";
import { VulnerabilityAlerts } from "@/components/vulnerability-alerts";
import { siteAlerts } from "@/lib/security/queries";
import { parseWordPressInventory } from "@/lib/wordpress-inventory";
import { UNGROUPED_ID } from "@/lib/group-cards";
import { canRunChecks, getDemoView } from "@/lib/demo/view";
import { DEMO_LIMITS } from "@/lib/demo/config";

export const dynamic = "force-dynamic";

export default async function SiteDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  await markStaleAuditRuns();

  const session = await auth();
  if (!session?.user?.id) notFound();
  try {
    await requireSiteAccess(session.user.id, id);
  } catch {
    notFound();
  }

  const site = await db.query.sites.findFirst({
    where: eq(sites.id, id),
    with: {
      group: { columns: { id: true, name: true } },
      auditRuns: {
        orderBy: [desc(auditRuns.createdAt)],
        limit: 10,
        with: { findings: true, pageResults: true },
      },
    },
  });

  if (!site) notFound();

  const demoView = await getDemoView();
  const canRun = canRunChecks(demoView, site.id);
  const visitorSite =
    demoView.demo && demoView.visitor?.siteId === site.id
      ? demoView.visitor
      : null;
  const recentUptime = await getRecentUptime(id, 7);
  const alerts = await siteAlerts(id);
  const canScan =
    session?.user?.id != null && site.teamId != null
      ? await isTeamOwner(session.user.id, site.teamId)
      : false;
  const hasInventory =
    site.platform === "vercel"
      ? Boolean(site.vercelProject)
      : site.auditRuns.some(
          (run) =>
            run.status === "completed" &&
            parseWordPressInventory(run.meta as Record<string, unknown> | null)
              ?.pluginAuditAvailable === true,
        );
  const missingConfig = (
    site.platform === "vercel"
      ? ["VERCEL_TOKEN", "GITHUB_TOKEN"]
      : ["WORDFENCE_API_KEY"]
  ).filter((name) => !process.env[name]);
  const latestRun = site.auditRuns[0];
  const previousRun = site.auditRuns[1];
  const diff =
    latestRun?.status === "completed" && previousRun?.status === "completed"
      ? await getRunDiff(latestRun.id, previousRun.id)
      : null;

  const serializedRuns: AuditRunRecord[] = site.auditRuns.map((run) => ({
    id: run.id,
    siteId: run.siteId,
    status: run.status,
    discoveryMethod: run.discoveryMethod,
    pagesChecked: run.pagesChecked,
    blockerCount: run.blockerCount,
    highCount: run.highCount,
    mediumCount: run.mediumCount,
    meta: run.meta as AuditRunRecord["meta"],
    errorMessage: run.errorMessage,
    startedAt: run.startedAt?.toISOString() ?? null,
    finishedAt: run.finishedAt?.toISOString() ?? null,
    createdAt: run.createdAt.toISOString(),
    findings: run.findings.map((finding) => ({
      id: finding.id,
      code: finding.code,
      severity: finding.severity,
      title: finding.title,
      detail: finding.detail,
      url: finding.url,
    })),
    pageResults: run.pageResults.map((result) => ({
      id: result.id,
      url: result.url,
      perfScore: result.perfScore,
      a11yScore: result.a11yScore,
      seoScore: result.seoScore,
      bestPracticesScore: result.bestPracticesScore,
      lcpMs: result.lcpMs,
      inpMs: result.inpMs,
      cls: result.cls,
    })),
  }));

  const perfTrendData = site.auditRuns
    .filter((run) => run.status === "completed")
    .map((run) => ({
      date: run.finishedAt?.toISOString() ?? run.createdAt.toISOString(),
      overallScore: resolveOverallScore({
        meta: run.meta as Record<string, unknown> | null,
        blockerCount: run.blockerCount ?? 0,
        highCount: run.highCount ?? 0,
        mediumCount: run.mediumCount ?? 0,
        pageResults: run.pageResults,
      }),
      grade: scoreToGrade(
        resolveOverallScore({
          meta: run.meta as Record<string, unknown> | null,
          blockerCount: run.blockerCount ?? 0,
          highCount: run.highCount ?? 0,
          mediumCount: run.mediumCount ?? 0,
          pageResults: run.pageResults,
        }),
      ),
    }))
    .slice(0, 10)
    .reverse();

  const uptimeChartData = recentUptime
    .slice()
    .reverse()
    .map((check) => ({
      date: check.checkedAt.toISOString(),
      up: check.isUp ? 1 : 0,
      responseMs: check.responseMs,
    }));

  const latestUptime = recentUptime[0];
  const latestCompletedRun = site.auditRuns.find(
    (run) => run.status === "completed",
  );
  const healthScore =
    latestCompletedRun != null
      ? resolveOverallScore({
          meta: latestCompletedRun.meta as Record<string, unknown> | null,
          blockerCount: latestCompletedRun.blockerCount ?? 0,
          highCount: latestCompletedRun.highCount ?? 0,
          mediumCount: latestCompletedRun.mediumCount ?? 0,
          pageResults: latestCompletedRun.pageResults,
        })
      : null;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href={`/groups/${site.group?.id ?? UNGROUPED_ID}`}
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            ← Back to {site.group?.name ?? "Ungrouped"}
          </Link>
          <h1 className="mt-2 flex items-center gap-3 text-2xl font-semibold tracking-tight">
            <PlatformIcon platform={site.platform} className="h-7 w-7" />
            {site.name}
          </h1>
          <p className="text-muted-foreground">
            {site.clientName} ·{" "}
            <a
              href={site.baseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              {site.baseUrl}
            </a>
            {" · "}
            <Badge variant="outline" className="gap-1.5">
              <PlatformIcon
                platform={site.platform}
                className="h-3 w-3"
                decorative
              />
              {platformLabel(site.platform)}
            </Badge>
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {latestCompletedRun && (
            <div
              className="flex flex-col items-end gap-1"
              title="Export the most recent completed audit"
            >
              <span className="text-xs text-muted-foreground">
                Latest report
              </span>
              <ExportReportButtons runId={latestCompletedRun.id} />
            </div>
          )}
          {demoView.demo ? null : (
            <Button variant="outline" asChild>
              <Link href={`/sites/${site.id}/settings`}>Settings</Link>
            </Button>
          )}
          {canRun ? (
            <>
              <RunUptimeButton siteId={site.id} />
              <RunAuditButton siteId={site.id} />
            </>
          ) : null}
        </div>
      </div>

      {visitorSite ? (
        <p className="rounded-md border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          Your demo site: audited up to {DEMO_LIMITS.maxPages} pages with
          Lighthouse on the home page.{" "}
          {Math.max(0, DEMO_LIMITS.auditsPerSite - visitorSite.auditsUsed)} of{" "}
          {DEMO_LIMITS.auditsPerSite} audits left. It and its results are
          deleted at {format(visitorSite.expiresAt, "HH:mm")} (server time).
          The first audit takes a few minutes; refresh to see progress.
        </p>
      ) : demoView.demo ? (
        <p className="rounded-md border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          A demo site: checked on the real schedule (uptime every 6 hours, a
          full audit every morning), so the history below is real. To run
          checks yourself, add your own site on the{" "}
          <Link href="/" className="underline">
            demo home page
          </Link>
          .
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardHeader>
            <CardDescription>Status</CardDescription>
            <CardTitle className="text-2xl">
              {latestUptime ? (
                <Badge variant={latestUptime.isUp ? "success" : "blocker"}>
                  {latestUptime.isUp ? "Up" : "Down"}
                </Badge>
              ) : (
                <span className="text-base font-normal text-muted-foreground">
                  Not checked yet
                </span>
              )}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>7-day uptime</CardDescription>
            <CardTitle className="text-2xl">
              {recentUptime.length > 0
                ? `${uptimePercent(recentUptime)}%`
                : "—"}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Response time</CardDescription>
            <CardTitle className="text-2xl">
              {latestUptime?.responseMs != null
                ? `${latestUptime.responseMs}ms`
                : "—"}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>SSL expires</CardDescription>
            <CardTitle className="text-2xl">
              {latestUptime?.sslDaysLeft != null
                ? `${latestUptime.sslDaysLeft}d`
                : "—"}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Audit grade</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {healthScore != null ? (
                <span className="flex items-baseline gap-2">
                  <span
                    className={
                      healthScore >= 75
                        ? "text-success"
                        : healthScore >= 50
                          ? "text-warning"
                          : "text-danger"
                    }
                  >
                    {scoreToGrade(healthScore)}
                  </span>
                  <span className="text-base font-normal text-muted-foreground">
                    {healthScore}%
                  </span>
                </span>
              ) : (
                "—"
              )}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {!latestUptime && (
        <p className="text-sm text-muted-foreground">
          Availability metrics populate when you run an audit or click Check
          uptime. Audits now include an uptime check automatically.
        </p>
      )}

      {demoView.demo ? null : (
      <VulnerabilityAlerts
        platform={site.platform}
        hasInventory={hasInventory}
        checkedAt={site.vulnerabilitiesCheckedAt}
        open={alerts.open}
        reviewed={alerts.reviewed}
        resolved={alerts.resolved}
        canScan={canScan}
        missingConfig={missingConfig}
      />
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Audit score trend</CardTitle>
            <CardDescription>
              Overall site grade over recent audits
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PerfTrendChart data={perfTrendData} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Uptime history</CardTitle>
            <CardDescription>
              Last 7 days of availability checks
            </CardDescription>
          </CardHeader>
          <CardContent>
            <UptimeChart data={uptimeChartData} />
          </CardContent>
        </Card>
      </div>

      <AuditSection
        siteId={site.id}
        maxPages={site.maxPages}
        browserMode={site.browserMode}
        platform={site.platform}
        sitemapUrl={site.sitemapUrl}
        wordpressPluginConfigured={Boolean(site.wordpressAuditKey)}
        jsBudgetKb={site.jsBudgetKb}
        initialRuns={serializedRuns}
      />

      {diff && (
        <Card>
          <CardHeader>
            <CardTitle>Changes since previous audit</CardTitle>
            <CardDescription>
              Comparing latest run to{" "}
              {previousRun?.finishedAt &&
                format(previousRun.finishedAt, "MMM d, yyyy")}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {diff.newFindings.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-blocker">
                  New issues ({diff.newFindings.length})
                </h3>
                <FindingsList findings={diff.newFindings} />
              </div>
            )}
            {diff.resolvedFindings.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-success">
                  Resolved ({diff.resolvedFindings.length})
                </h3>
                <FindingsList findings={diff.resolvedFindings} />
              </div>
            )}
            {diff.newFindings.length === 0 &&
              diff.resolvedFindings.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No changes between the last two completed audits.
                </p>
              )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
