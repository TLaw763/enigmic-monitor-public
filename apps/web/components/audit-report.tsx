"use client";

import { useMemo, useState } from "react";
import {
  buildAuditReport,
  gradeBgClass,
  gradeColorClass,
  sortChecksByCriticality,
  type AuditCategory,
  type AuditCheck,
  type AuditFindingInput,
  type AuditPageResultInput,
  type AuditReportModel,
  type CheckStatus,
} from "@/lib/audit-report";
import { cn } from "@/lib/utils";
import { FindingsList, type FindingItem } from "@/components/findings-list";
import { AuditRecommendations } from "@/components/audit-recommendations";
import { LighthouseErrors } from "@/components/audit-summary";
import { PageLoadWaterfall } from "@/components/page-waterfall";
import {
  partitionPlugins,
  sortWordPressComponents,
  type WordPressComponent,
  type WordPressInventory,
} from "@/lib/wordpress-inventory";

interface AuditReportViewProps {
  /** Enables the page load waterfall, which is fetched per run. */
  runId?: string;
  findings: FindingItem[];
  pageResults: AuditPageResultInput[];
  meta: Record<string, unknown> | null | undefined;
  platform: string;
  sitemapUrl?: string | null;
  pagesChecked: number | null;
  browserMode: boolean;
  wordpressPluginConfigured?: boolean;
  jsBudgetKb?: number;
}

function statusIcon(status: CheckStatus): string {
  if (status === "pass") return "✓";
  if (status === "warn") return "!";
  if (status === "fail") return "✕";
  return "—";
}

function statusClass(status: CheckStatus): string {
  if (status === "pass")
    return "text-success bg-success-soft border-success/20";
  if (status === "warn")
    return "text-warning bg-warning-soft border-warning/20";
  if (status === "fail") return "text-danger bg-danger-soft border-danger/20";
  return "text-muted-foreground bg-muted/40 border-border";
}

function GradeBadge({
  grade,
  score,
  size = "lg",
}: {
  grade: string;
  score: number;
  size?: "lg" | "sm";
}) {
  const large = size === "lg";
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col items-center justify-center rounded-xl border font-semibold",
        gradeBgClass(grade),
        large ? "h-24 w-24" : "h-14 w-14",
      )}
    >
      <span
        className={cn(
          gradeColorClass(grade),
          large ? "text-4xl leading-none" : "text-2xl leading-none",
        )}
      >
        {grade}
      </span>
      {large && (
        <span className="mt-1 text-sm font-semibold tabular-nums text-muted-foreground">
          {score}%
        </span>
      )}
    </div>
  );
}

function CheckRow({ check }: { check: AuditCheck }) {
  return (
    <div className="flex items-start gap-3 py-2.5">
      <span
        className={cn(
          "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
          statusClass(check.status),
        )}
        aria-hidden
      >
        {statusIcon(check.status)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium">{check.label}</p>
          {check.value && (
            <span className="shrink-0 text-sm font-semibold tabular-nums text-muted-foreground">
              {check.value}
            </span>
          )}
        </div>
        {check.detail && (
          <p className="mt-0.5 text-xs text-muted-foreground">{check.detail}</p>
        )}
      </div>
    </div>
  );
}

function PluginInventoryRow({ plugin }: { plugin: WordPressComponent }) {
  return (
    <div className="flex items-start gap-3 py-2">
      <span
        className={cn(
          "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold",
          statusClass(plugin.status),
        )}
        aria-hidden
      >
        {statusIcon(plugin.status)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm">{plugin.name}</p>
          <span className="shrink-0 text-xs font-semibold tabular-nums text-muted-foreground">
            {plugin.latestVersion
              ? `${plugin.version} → ${plugin.latestVersion}`
              : plugin.version}
          </span>
        </div>
        {plugin.detail && (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {plugin.detail}
          </p>
        )}
      </div>
    </div>
  );
}

function activePluginGroups(plugins: WordPressComponent[]) {
  const major = plugins.filter(
    (plugin) =>
      plugin.updateAvailable &&
      (plugin.updateSeverity === "major" ||
        plugin.updateSeverity === "unknown"),
  );
  const minor = plugins.filter(
    (plugin) => plugin.updateAvailable && plugin.updateSeverity === "minor",
  );
  const patch = plugins.filter(
    (plugin) => plugin.updateAvailable && plugin.updateSeverity === "patch",
  );
  const current = plugins.filter((plugin) => !plugin.updateAvailable);

  return [
    {
      label: "Major updates behind",
      plugins: sortWordPressComponents(major),
      tone: "text-danger",
    },
    {
      label: "Minor updates available",
      plugins: sortWordPressComponents(minor),
      tone: "text-warning",
    },
    {
      label: "Patch updates available",
      plugins: sortWordPressComponents(patch),
      tone: "text-warning",
    },
    {
      label: "Up to date",
      plugins: sortWordPressComponents(current),
      tone: "text-muted-foreground",
    },
  ].filter((group) => group.plugins.length > 0);
}

function ExpandablePluginCheckRow({
  check,
  plugins,
  variant = "active",
}: {
  check: AuditCheck;
  plugins: WordPressComponent[];
  variant?: "active" | "inactive";
}) {
  const [expanded, setExpanded] = useState(
    check.status === "fail" || check.status === "warn",
  );
  const groups =
    variant === "active"
      ? activePluginGroups(plugins)
      : [
          {
            label: "Consider removing",
            plugins: sortWordPressComponents(plugins),
            tone: "text-warning",
          },
        ];

  return (
    <div className="py-2.5">
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        className="flex w-full items-start gap-3 text-left"
        aria-expanded={expanded}
      >
        <span
          className={cn(
            "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
            statusClass(check.status),
          )}
          aria-hidden
        >
          {statusIcon(check.status)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">{check.label}</p>
            <div className="flex shrink-0 items-center gap-2">
              {check.value && (
                <span className="text-sm font-semibold tabular-nums text-muted-foreground">
                  {check.value}
                </span>
              )}
              <span className="text-sm text-muted-foreground">
                {expanded ? "−" : "+"}
              </span>
            </div>
          </div>
          {check.detail && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {check.detail}
            </p>
          )}
        </div>
      </button>
      {expanded && (
        <div
          className={cn(
            "ml-9 mt-2 space-y-3 rounded-md border px-3 py-2",
            variant === "inactive"
              ? "border-warning/20 bg-warning-soft"
              : "bg-muted/5",
          )}
        >
          {groups.map((group) => (
            <div key={group.label}>
              <p
                className={cn(
                  "text-xs font-semibold uppercase tracking-wide",
                  group.tone,
                )}
              >
                {group.label} ({group.plugins.length})
              </p>
              <div className="mt-1 divide-y">
                {group.plugins.map((plugin) => (
                  <PluginInventoryRow
                    key={`${variant}-${plugin.slug ?? plugin.name}`}
                    plugin={plugin}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CategoryCard({
  category,
  wordpressInventory,
}: {
  category: AuditCategory;
  wordpressInventory?: WordPressInventory | null;
}) {
  const hasIssues = category.checks.some(
    (check) => check.status === "fail" || check.status === "warn",
  );
  const [open, setOpen] = useState(hasIssues || category.id === "software");
  const { active, inactive } = wordpressInventory
    ? partitionPlugins(wordpressInventory.plugins)
    : { active: [], inactive: [] };

  return (
    <div className="rounded-lg border bg-card">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-4 px-4 py-4 text-left"
      >
        <GradeBadge grade={category.grade} score={category.score} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="font-semibold">{category.name}</p>
            <span className="text-sm tabular-nums text-muted-foreground">
              {category.score}%
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {category.issueCount === 0
              ? "All key checks passed"
              : `${category.issueCount} issue${category.issueCount === 1 ? "" : "s"} in this area`}
          </p>
        </div>
        <span className="text-sm text-muted-foreground">
          {open ? "−" : "+"}
        </span>
      </button>
      {open && (
        <div className="divide-y border-t px-4">
          {category.checks.map((check) => {
            if (check.id === "wp-plugins-active" && active.length > 0) {
              return (
                <ExpandablePluginCheckRow
                  key={check.id}
                  check={check}
                  plugins={active}
                  variant="active"
                />
              );
            }
            if (check.id === "wp-plugins-inactive" && inactive.length > 0) {
              return (
                <ExpandablePluginCheckRow
                  key={check.id}
                  check={check}
                  plugins={inactive}
                  variant="inactive"
                />
              );
            }
            return <CheckRow key={check.id} check={check} />;
          })}
        </div>
      )}
    </div>
  );
}

function ReportHeader({ report }: { report: AuditReportModel }) {
  return (
    <div className="rounded-lg border bg-linear-to-br from-muted/30 to-background p-5">
      <div className="flex flex-wrap items-center gap-5">
        <GradeBadge grade={report.overallGrade} score={report.overallScore} />
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <p className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
              Site audit grade
            </p>
            <p className="text-2xl font-semibold">{report.overallLabel}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {report.categories.map((category) => (
              <span
                key={category.id}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs font-medium",
                  gradeBgClass(category.grade),
                  gradeColorClass(category.grade),
                )}
              >
                {category.name}: {category.grade}
              </span>
            ))}
          </div>
          {report.primaryUrl && (
            <p className="truncate text-xs text-muted-foreground">
              Primary page tested:{" "}
              {report.primaryUrl.replace(/^https?:\/\//, "")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function KeyMetricsRow({ report }: { report: AuditReportModel }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      {report.keyMetrics.map((metric) => (
        <div
          key={metric.label}
          className={cn(
            "rounded-lg border px-4 py-3",
            metric.status === "pass"
              ? "border-success/20 bg-success-soft"
              : metric.status === "warn"
                ? "border-warning/20 bg-warning-soft"
                : metric.status === "fail"
                  ? "border-danger/20 bg-danger-soft"
                  : "bg-muted/20",
          )}
        >
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {metric.label}
          </p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{metric.value}</p>
          {metric.hint && (
            <p className="mt-1 text-xs text-muted-foreground">{metric.hint}</p>
          )}
        </div>
      ))}
    </div>
  );
}

const BROWSER_ISSUE_CODES = new Set([
  "console-errors",
  "requests-failed",
  "hydration-mismatch",
]);

function BrowserIssuesBreakdown({
  findings,
  browserPagesChecked,
}: {
  findings: FindingItem[];
  browserPagesChecked?: string[] | null;
}) {
  const browserFindings = findings.filter(
    (finding) => finding.code && BROWSER_ISSUE_CODES.has(finding.code),
  );
  if (browserFindings.length === 0 && !browserPagesChecked?.length) return null;

  const byPage = new Map<string, FindingItem[]>();
  for (const finding of browserFindings) {
    const page = finding.url ?? "Unknown page";
    const current = byPage.get(page) ?? [];
    current.push(finding);
    byPage.set(page, current);
  }

  const checked =
    browserPagesChecked?.map((url) => url.replace(/^https?:\/\//, "")) ?? [];

  return (
    <div className="rounded-lg border px-4 py-4">
      <h3 className="text-sm font-semibold">Browser checks by page</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Headless Chrome loads up to three crawled URLs (not only the homepage).
        Only DevTools <span className="font-mono">console.error</span> and
        uncaught exceptions count—not ordinary log lines (e.g. chat widget debug
        output). Identical messages on multiple pages count once toward grades
        and issue totals; this section still lists every affected URL.
      </p>
      {checked.length > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          Pages checked this run:{" "}
          <span className="text-foreground">{checked.join(", ")}</span>
        </p>
      )}
      {browserFindings.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          No console errors or failed requests on the pages above.
        </p>
      ) : (
        <div className="mt-4 space-y-4">
          {[...byPage.entries()].map(([page, pageFindings]) => (
            <div key={page} className="rounded-md border bg-muted/10 px-3 py-3">
              <p className="truncate text-sm font-medium">
                {page.replace(/^https?:\/\//, "")}
              </p>
              <ul className="mt-2 space-y-2">
                {pageFindings.map((finding, index) => (
                  <li
                    key={`${page}-${finding.code}-${index}`}
                    className="rounded-md border border-warning/20 bg-warning-soft px-3 py-2 text-sm"
                  >
                    <p className="font-medium">{finding.title}</p>
                    {finding.detail && (
                      <p className="mt-1 whitespace-pre-wrap font-mono text-xs text-muted-foreground">
                        {finding.detail}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function BrokenLinksBreakdown({ findings }: { findings: FindingItem[] }) {
  const broken = findings.filter((finding) => finding.code === "link-broken");
  if (broken.length === 0) return null;

  const byPage = new Map<string, FindingItem[]>();
  for (const finding of broken) {
    const page = finding.url ?? "Unknown page";
    const current = byPage.get(page) ?? [];
    current.push(finding);
    byPage.set(page, current);
  }

  const pages = [...byPage.entries()].sort((a, b) => b[1].length - a[1].length);

  return (
    <div className="rounded-lg border px-4 py-4">
      <h3 className="text-sm font-semibold">Broken links by page</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        {broken.length} broken link{broken.length === 1 ? "" : "s"} found on{" "}
        {pages.length} scanned page{pages.length === 1 ? "" : "s"}
      </p>
      <div className="mt-4 space-y-4">
        {pages.map(([page, pageFindings]) => (
          <div key={page} className="rounded-md border bg-muted/10 px-3 py-3">
            <p className="truncate text-sm font-medium">
              {page.replace(/^https?:\/\//, "")}
            </p>
            <ul className="mt-2 space-y-2">
              {pageFindings.map((finding, index) => (
                <li
                  key={`${page}-${finding.title}-${index}`}
                  className="rounded-md border border-danger/20 bg-danger-soft px-3 py-2 text-sm"
                >
                  <p className="font-medium">{finding.title}</p>
                  {finding.detail && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {finding.detail}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AuditReportView({
  runId,
  findings,
  pageResults,
  meta,
  platform,
  sitemapUrl,
  pagesChecked,
  browserMode,
  wordpressPluginConfigured,
  jsBudgetKb,
}: AuditReportViewProps) {
  const [showAllIssues, setShowAllIssues] = useState(false);

  const report = useMemo(
    () =>
      buildAuditReport({
        findings: findings as AuditFindingInput[],
        pageResults,
        meta,
        platform,
        pagesChecked,
        jsBudgetKb,
      }),
    [findings, pageResults, meta, platform, pagesChecked, jsBudgetKb],
  );

  const failedChecks = useMemo(
    () =>
      sortChecksByCriticality(
        report.categories.flatMap((category) => category.checks),
      ).filter((check) => check.status === "fail" || check.status === "warn"),
    [report.categories],
  );

  return (
    <div className="space-y-6">
      <ReportHeader report={report} />
      <KeyMetricsRow report={report} />

      <div>
        <div className="mb-3 flex items-end justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold">Audit breakdown</h3>
            <p className="text-xs text-muted-foreground">
              Graded checks across performance, SEO, security, and site quality
            </p>
          </div>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {report.categories.map((category) => (
            <CategoryCard
              key={category.id}
              category={category}
              wordpressInventory={
                category.id === "software" ? report.wordpressInventory : null
              }
            />
          ))}
        </div>
      </div>

      {runId && pageResults.length > 0 && (
        <PageLoadWaterfall key={runId} runId={runId} />
      )}

      <BrokenLinksBreakdown findings={findings} />

      <BrowserIssuesBreakdown
        findings={findings}
        browserPagesChecked={
          Array.isArray(meta?.browser_pages_checked)
            ? (meta.browser_pages_checked as string[])
            : null
        }
      />

      {failedChecks.length > 0 && (
        <div className="rounded-lg border px-4 py-4">
          <h3 className="text-sm font-semibold">Priority fixes</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Items that need attention first, in plain language
          </p>
          <ul className="mt-3 space-y-2">
            {failedChecks.slice(0, 8).map((check) => (
              <li
                key={check.id}
                className={cn(
                  "flex items-start gap-2 rounded-md border px-3 py-2 text-sm",
                  check.status === "fail"
                    ? "border-danger/20 bg-danger-soft"
                    : "border-warning/20 bg-warning-soft",
                )}
              >
                <span className="font-medium">{check.label}</span>
                <span className="text-muted-foreground">—</span>
                <span className="text-muted-foreground">{check.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <AuditRecommendations
        meta={meta}
        pagesChecked={pagesChecked}
        pageResultsCount={pageResults.length}
        browserMode={browserMode}
        findingsCount={report.totalIssues}
        platform={platform}
        sitemapUrl={sitemapUrl}
        wordpressPluginConfigured={wordpressPluginConfigured}
      />

      <LighthouseErrors meta={meta} />

      <div className="rounded-lg border">
        <button
          type="button"
          onClick={() => setShowAllIssues((value) => !value)}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold"
        >
          <span>
            All issues ({report.totalIssues}
            {findings.length !== report.totalIssues
              ? ` unique · ${findings.length} rows`
              : ""}
            )
          </span>
          <span className="text-muted-foreground">
            {showAllIssues ? "Hide" : "Show"}
          </span>
        </button>
        {showAllIssues && (
          <div className="border-t px-4 pb-4 pt-2">
            {findings.length !== report.totalIssues && (
              <p className="mb-3 text-xs text-muted-foreground">
                Full list includes one row per scanned page when the same
                browser issue repeats site-wide.
              </p>
            )}
            <FindingsList findings={findings} />
          </div>
        )}
      </div>
    </div>
  );
}
