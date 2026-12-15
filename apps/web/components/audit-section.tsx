"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { AuditReportView } from "@/components/audit-report";
import { ExportReportButtons } from "@/components/export-report-buttons";
import { getAuditMetaRecord } from "@/components/audit-summary";
import { resolveOverallScore } from "@/lib/audit-insights";
import { scoreToGrade } from "@/lib/audit-report";
import type { AuditPhase, AuditRunProgress, AuditRunRecord } from "@/lib/types";
import {
  isInProgressAuditRun,
  isStaleAuditRun,
  STALE_AUDIT_RUN_MESSAGE,
} from "@/lib/stale-audit-runs";
import { cn, formatElapsed, formatUrlShort } from "@/lib/utils";

const PHASES: Array<{ id: AuditPhase; label: string }> = [
  { id: "queued", label: "Queued" },
  { id: "discovering", label: "Discover" },
  { id: "checking", label: "Check pages" },
  { id: "links", label: "Check links" },
  { id: "scripts", label: "Scripts" },
  { id: "lighthouse", label: "Performance" },
  { id: "saving", label: "Save" },
];

interface AuditSectionProps {
  siteId: string;
  maxPages: number;
  browserMode: boolean;
  platform: string;
  sitemapUrl?: string | null;
  wordpressPluginConfigured?: boolean;
  jsBudgetKb: number;
  initialRuns: AuditRunRecord[];
}

function getProgress(run: AuditRunRecord): AuditRunProgress | null {
  if (!run.meta || typeof run.meta !== "object" || Array.isArray(run.meta)) {
    return null;
  }

  const meta = run.meta as AuditRunProgress;
  return meta.phase ? meta : null;
}

function phaseIndex(phase: AuditPhase | undefined): number {
  if (!phase) return 0;
  const index = PHASES.findIndex((item) => item.id === phase);
  return index >= 0 ? index : 0;
}

function computePercent(
  run: AuditRunRecord,
  progress: AuditRunProgress | null,
): number {
  if (run.status === "pending") return 5;

  if (!progress) return 10;

  switch (progress.phase) {
    case "starting":
      return 8;
    case "discovering":
      return 15;
    case "checking":
      if (progress.current != null && progress.total) {
        return 15 + Math.round((progress.current / progress.total) * 45);
      }
      return 25;
    case "links":
      if (progress.current != null && progress.total) {
        return 60 + Math.round((progress.current / progress.total) * 12);
      }
      return 62;
    case "scripts":
      return 75;
    case "browser":
      return 80;
    case "lighthouse":
      if (progress.lighthouseCurrent != null && progress.lighthouseTotal) {
        return (
          80 +
          Math.round(
            (progress.lighthouseCurrent / progress.lighthouseTotal) * 15,
          )
        );
      }
      return 85;
    case "saving":
      return 97;
    default:
      return 10;
  }
}

function statusMessage(
  run: AuditRunRecord,
  progress: AuditRunProgress | null,
  queuePosition: number | null,
): string {
  if (run.status === "pending") {
    if (queuePosition != null && queuePosition > 1) {
      return `Waiting in queue (position ${queuePosition})`;
    }
    if (queuePosition === 1) {
      return "Next in queue — worker should start shortly";
    }
    return "Waiting for worker to pick up this audit";
  }

  if (run.status === "failed") {
    return run.errorMessage ?? "Audit failed";
  }

  if (run.status === "completed" && run.finishedAt) {
    return `Completed ${format(new Date(run.finishedAt), "MMM d, yyyy HH:mm")} · ${run.pagesChecked ?? 0} pages via ${run.discoveryMethod ?? "unknown"}`;
  }

  if (progress?.message) return progress.message;

  switch (progress?.phase) {
    case "starting":
      return "Starting audit";
    case "discovering":
      return "Discovering pages";
    case "checking":
      if (progress.current != null && progress.total) {
        return `Checking page ${progress.current} of ${progress.total}`;
      }
      return "Checking pages";
    case "links":
      if (progress.current != null && progress.total) {
        return `Checking links ${progress.current} of ${progress.total}`;
      }
      return "Checking links on scanned pages";
    case "scripts":
      return "Analyzing JavaScript bundles";
    case "browser":
      return "Running browser checks";
    case "lighthouse":
      if (progress.lighthouseCurrent != null && progress.lighthouseTotal) {
        return `Performance test ${progress.lighthouseCurrent} of ${progress.lighthouseTotal}`;
      }
      return "Running Lighthouse";
    case "saving":
      return "Saving results";
    default:
      return "Audit in progress";
  }
}

function runSummaryText(run: AuditRunRecord): string {
  if (run.status !== "completed") {
    return `${run.pagesChecked ?? 0} pages · ${run.blockerCount ?? 0} blockers · ${run.highCount ?? 0} high · ${run.mediumCount ?? 0} medium`;
  }

  const grade = scoreToGrade(
    resolveOverallScore({
      meta: run.meta as Record<string, unknown> | null,
      blockerCount: run.blockerCount ?? 0,
      highCount: run.highCount ?? 0,
      mediumCount: run.mediumCount ?? 0,
      pageResults: run.pageResults ?? [],
    }),
  );
  const issueCount =
    run.findings?.length ??
    (run.blockerCount ?? 0) + (run.highCount ?? 0) + (run.mediumCount ?? 0);

  return `${grade} · ${run.pagesChecked ?? 0} pages · ${issueCount} issues`;
}

function estimateRemaining(
  run: AuditRunRecord,
  progress: AuditRunProgress | null,
  maxPages: number,
): string | null {
  if (!isInProgressAuditRun(run)) return null;

  if (run.status === "pending") {
    return "Usually starts within a few seconds once the worker is running";
  }

  const percent = computePercent(run, progress);
  if (percent <= 10) {
    return `Large sites can take several minutes (up to ${maxPages} pages + performance testing)`;
  }

  if (!run.startedAt) return null;

  const elapsed = Date.now() - new Date(run.startedAt).getTime();
  if (percent <= 0 || elapsed < 5000) return null;

  const estimatedTotal = elapsed / (percent / 100);
  const remaining = Math.max(0, estimatedTotal - elapsed);
  if (remaining < 5000) return "Almost done";
  return `About ${formatElapsed(remaining)} remaining`;
}

export function AuditSection({
  siteId,
  maxPages,
  browserMode,
  platform,
  sitemapUrl,
  wordpressPluginConfigured,
  jsBudgetKb,
  initialRuns,
}: AuditSectionProps) {
  const router = useRouter();
  const [runs, setRuns] = useState(initialRuns);
  const [selectedRunId, setSelectedRunId] = useState(
    initialRuns[0]?.id ?? null,
  );
  const [loadingRunId, setLoadingRunId] = useState<string | null>(null);

  const latestRun = runs[0];
  const selectedRun =
    runs.find((run) => run.id === selectedRunId) ?? latestRun ?? null;

  const isActive = latestRun != null && isInProgressAuditRun(latestRun);

  useEffect(() => {
    setRuns(initialRuns);
  }, [initialRuns]);

  async function loadRunDetails(runId: string) {
    setSelectedRunId(runId);
    const cached = runs.find((run) => run.id === runId);
    if (cached?.findings && cached.pageResults !== undefined) return;

    setLoadingRunId(runId);
    try {
      const res = await fetch(`/api/runs/${runId}`, { cache: "no-store" });
      if (!res.ok) return;
      const detail = (await res.json()) as AuditRunRecord;
      setRuns((current) =>
        current.map((run) =>
          run.id === runId
            ? {
                ...run,
                ...detail,
                startedAt: detail.startedAt,
                finishedAt: detail.finishedAt,
                createdAt: detail.createdAt,
              }
            : run,
        ),
      );
    } finally {
      setLoadingRunId(null);
    }
  }

  useEffect(() => {
    if (!isActive) return;

    let cancelled = false;

    async function poll() {
      try {
        const res = await fetch(`/api/runs?siteId=${siteId}`, {
          cache: "no-store",
        });
        if (!res.ok || cancelled) return;

        const nextRuns = (await res.json()) as AuditRunRecord[];
        if (cancelled) return;

        setRuns(nextRuns.slice(0, 10));

        const latest = nextRuns[0];
        if (latest && !isInProgressAuditRun(latest)) {
          router.refresh();
        }
      } catch {
        // Ignore transient polling errors.
      }
    }

    poll();
    const interval = window.setInterval(poll, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [isActive, siteId, router]);

  const [, setTick] = useState(0);
  useEffect(() => {
    if (!isActive) return;
    const interval = window.setInterval(
      () => setTick((value) => value + 1),
      1000,
    );
    return () => window.clearInterval(interval);
  }, [isActive]);

  const progress = selectedRun ? getProgress(selectedRun) : null;
  const percent = selectedRun ? computePercent(selectedRun, progress) : 0;
  const selectedMeta = selectedRun
    ? getAuditMetaRecord(selectedRun.meta)
    : null;
  const viewingHistorical =
    selectedRun != null && latestRun != null && selectedRun.id !== latestRun.id;

  const queuePosition = useMemo(() => {
    if (
      !latestRun ||
      !isInProgressAuditRun(latestRun) ||
      latestRun.status !== "pending"
    )
      return null;
    const pending = runs
      .filter((run) => run.status === "pending" && !isStaleAuditRun(run))
      .sort(
        (a, b) =>
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      );
    const index = pending.findIndex((run) => run.id === latestRun.id);
    return index >= 0 ? index + 1 : null;
  }, [latestRun, runs]);

  const elapsedMs =
    latestRun?.startedAt != null
      ? Date.now() - new Date(latestRun.startedAt).getTime()
      : latestRun?.createdAt != null
        ? Date.now() - new Date(latestRun.createdAt).getTime()
        : 0;

  const stalePending =
    latestRun?.status === "pending" &&
    latestRun.createdAt != null &&
    Date.now() - new Date(latestRun.createdAt).getTime() > 30000;

  if (!latestRun) return null;

  const remaining = estimateRemaining(
    selectedRun ?? latestRun,
    progress,
    maxPages,
  );
  const displayRun = selectedRun ?? latestRun;

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 space-y-1">
              <CardTitle>
                {viewingHistorical ? "Audit report" : "Latest audit report"}
              </CardTitle>
              <CardDescription>
                {viewingHistorical && displayRun.finishedAt
                  ? `Viewing audit from ${format(new Date(displayRun.finishedAt), "MMM d, yyyy HH:mm")} · `
                  : ""}
                {statusMessage(displayRun, progress, queuePosition)}
              </CardDescription>
            </div>
            {displayRun.status === "completed" && (
              <div className="flex flex-col items-end gap-1">
                <span className="text-xs text-muted-foreground">
                  This report
                </span>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <ExportReportButtons runId={displayRun.id} />
                  {(displayRun.blockerCount ?? 0) > 0 && (
                    <Badge variant="blocker">
                      {displayRun.blockerCount} blockers
                    </Badge>
                  )}
                  {(displayRun.highCount ?? 0) > 0 && (
                    <Badge variant="high">{displayRun.highCount} high</Badge>
                  )}
                  {(displayRun.mediumCount ?? 0) > 0 && (
                    <Badge variant="medium">
                      {displayRun.mediumCount} medium
                    </Badge>
                  )}
                  {(displayRun.blockerCount ?? 0) === 0 &&
                    (displayRun.highCount ?? 0) === 0 &&
                    (displayRun.mediumCount ?? 0) === 0 && (
                      <Badge variant="success">Clean</Badge>
                    )}
                </div>
              </div>
            )}
            {isActive && !viewingHistorical && (
              <Badge variant="outline">
                {latestRun.status === "pending" ? "Queued" : "Running"}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {isActive && !viewingHistorical ? (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">
                    {progress?.phase === "checking" &&
                    progress.current != null &&
                    progress.total
                      ? `Page ${progress.current} / ${progress.total}`
                      : progress?.phase === "links" &&
                          progress.current != null &&
                          progress.total
                        ? `Links ${progress.current} / ${progress.total}`
                        : progress?.phase === "lighthouse" &&
                            progress.lighthouseCurrent != null &&
                            progress.lighthouseTotal
                          ? `Performance test ${progress.lighthouseCurrent} / ${progress.lighthouseTotal}`
                          : "Progress"}
                  </span>
                  <span className="font-medium tabular-nums">{percent}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-500 ease-out"
                    style={{ width: `${percent}%` }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                <span>Elapsed: {formatElapsed(elapsedMs)}</span>
                {remaining && <span>{remaining}</span>}
              </div>

              {progress?.currentUrl && (
                <p className="truncate text-sm text-muted-foreground">
                  Current: {formatUrlShort(progress.currentUrl)}
                </p>
              )}

              <ol className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {PHASES.map((phase, index) => {
                  const currentIndex =
                    latestRun.status === "pending"
                      ? 0
                      : phaseIndex(progress?.phase ?? "starting");
                  const state =
                    index < currentIndex
                      ? "done"
                      : index === currentIndex
                        ? "active"
                        : "upcoming";

                  return (
                    <li
                      key={phase.id}
                      className={`rounded-md border px-3 py-2 text-xs ${
                        state === "done"
                          ? "border-success/30 bg-success-soft text-success"
                          : state === "active"
                            ? "border-primary/30 bg-primary/5 text-foreground"
                            : "border-border text-muted-foreground"
                      }`}
                    >
                      {phase.label}
                    </li>
                  );
                })}
              </ol>

              {stalePending && (
                <div className="rounded-md border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
                  This audit has been queued for over 30 seconds. Make sure the
                  background worker is running:{" "}
                  <code className="rounded bg-background/80 px-1.5 py-0.5">
                    pnpm worker
                  </code>
                </div>
              )}
            </>
          ) : displayRun.status === "completed" ? (
            <AuditReportView
              runId={displayRun.id}
              findings={displayRun.findings ?? []}
              pageResults={displayRun.pageResults ?? []}
              meta={selectedMeta}
              platform={platform}
              sitemapUrl={sitemapUrl}
              pagesChecked={displayRun.pagesChecked}
              browserMode={browserMode}
              wordpressPluginConfigured={wordpressPluginConfigured}
              jsBudgetKb={jsBudgetKb}
            />
          ) : displayRun.status === "failed" ||
            (isStaleAuditRun(displayRun) &&
              (displayRun.status === "pending" ||
                displayRun.status === "running")) ? (
            <p className="text-sm text-danger">
              {displayRun.errorMessage ?? STALE_AUDIT_RUN_MESSAGE}
            </p>
          ) : null}
          {loadingRunId === displayRun.id && (
            <p className="text-sm text-muted-foreground">
              Loading audit details…
            </p>
          )}
        </CardContent>
      </Card>

      {runs.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Audit history</CardTitle>
            <CardDescription>
              {runs.filter((run) => isInProgressAuditRun(run)).length > 0
                ? `${runs.filter((run) => isInProgressAuditRun(run)).length} audit(s) in progress or queued · click a run to view results`
                : "Click a run to view its full results"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {runs.map((run) => {
                const runProgress = getProgress(run);
                const active = isInProgressAuditRun(run);
                const isSelected = run.id === displayRun.id;

                return (
                  <li
                    key={run.id}
                    className={cn(
                      "flex items-center gap-2",
                      isSelected && "bg-accent",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => loadRunDetails(run.id)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-4 py-3 pl-0 pr-2 text-left text-sm transition-colors hover:bg-accent"
                    >
                      <div className="min-w-0">
                        <p className="font-medium">
                          {run.finishedAt
                            ? format(
                                new Date(run.finishedAt),
                                "MMM d, yyyy HH:mm",
                              )
                            : format(
                                new Date(run.createdAt),
                                "MMM d, yyyy HH:mm",
                              )}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {active
                            ? (runProgress?.message ?? run.status)
                            : runSummaryText(run)}
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <Badge
                          variant={
                            run.status === "completed"
                              ? "success"
                              : run.status === "failed"
                                ? "blocker"
                                : "outline"
                          }
                        >
                          {run.status}
                        </Badge>
                        {isSelected && <Badge variant="outline">Viewing</Badge>}
                      </div>
                    </button>
                    {run.status === "completed" && (
                      <div className="shrink-0 pr-2">
                        <ExportReportButtons runId={run.id} compact />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}
    </>
  );
}
