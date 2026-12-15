import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  sites,
  auditRuns,
  findings,
  pageResults,
  pageTimings,
  uptimeChecks,
  type Site,
} from "@/lib/db/schema";
import type { AuditRunProgress, LighthouseResult } from "@/lib/types";
import {
  countSeverities,
  findingsFromLighthouse,
  normalizeAuditUrl,
} from "@/lib/audit-insights";
import { buildAuditReport, dedupeFindingsForScoring } from "@/lib/audit-report";
import { runAudit } from "./audit-worker";
import { runUptimeCheck } from "./uptime-worker";
import { selectLighthouseUrls } from "./lighthouse-urls";
import type { AuditReport } from "@/lib/types";
import { isDemoMode } from "@/lib/demo/config";
import { assertPublicUrl } from "@/lib/demo/public-url";

/** Waterfalls are large; keep them for each site's most recent audits only. */
const PAGE_TIMING_RUNS_KEPT = 10;

async function savePageTimings(
  siteId: string,
  runId: string,
  results: LighthouseResult[],
) {
  const rows = results.flatMap((r) =>
    r.timing ? [{ runId, url: r.url, data: r.timing }] : [],
  );
  if (rows.length === 0) return;
  await db.insert(pageTimings).values(rows);

  const kept = await db
    .select({ id: auditRuns.id })
    .from(auditRuns)
    .where(and(eq(auditRuns.siteId, siteId), eq(auditRuns.type, "audit")))
    .orderBy(desc(auditRuns.createdAt))
    .limit(PAGE_TIMING_RUNS_KEPT);

  await db.delete(pageTimings).where(
    and(
      inArray(
        pageTimings.runId,
        db
          .select({ id: auditRuns.id })
          .from(auditRuns)
          .where(eq(auditRuns.siteId, siteId)),
      ),
      notInArray(pageTimings.runId, [runId, ...kept.map((run) => run.id)]),
    ),
  );
}

async function updateRunProgress(
  runId: string,
  progress: AuditRunProgress,
  pagesChecked?: number,
) {
  const run = await db.query.auditRuns.findFirst({
    where: eq(auditRuns.id, runId),
  });

  const existing =
    run?.meta && typeof run.meta === "object" && !Array.isArray(run.meta)
      ? (run.meta as Record<string, unknown>)
      : {};

  await db
    .update(auditRuns)
    .set({
      meta: {
        ...existing,
        ...progress,
        updatedAt: progress.updatedAt ?? new Date().toISOString(),
      },
      ...(pagesChecked != null ? { pagesChecked } : {}),
    })
    .where(eq(auditRuns.id, runId));
}

export async function executeAuditRun(siteId: string, runId: string) {
  const existingRun = await db.query.auditRuns.findFirst({
    where: eq(auditRuns.id, runId),
  });

  if (!existingRun) {
    throw new Error(`Audit run ${runId} not found`);
  }

  if (existingRun.status === "completed") {
    console.warn(`Audit run ${runId} already completed, skipping job`);
    return;
  }

  if (existingRun.status === "failed") {
    console.warn(`Audit run ${runId} already failed, skipping job`);
    return;
  }

  const site = await db.query.sites.findFirst({
    where: eq(sites.id, siteId),
  });

  if (!site) {
    throw new Error(`Site ${siteId} not found`);
  }

  await db
    .update(auditRuns)
    .set({
      status: "running",
      startedAt: new Date(),
      meta: {
        phase: "starting",
        message: "Starting audit",
        updatedAt: new Date().toISOString(),
      },
    })
    .where(eq(auditRuns.id, runId));

  try {
    const auditUrl = normalizeAuditUrl(site.baseUrl);
    // Demo: a visitor's host could have been re-pointed since it was added.
    if (isDemoMode()) await assertPublicUrl(auditUrl);
    let pluginMeta: Record<string, unknown> | undefined;
    let report: AuditReport;

    if (site.platform === "wordpress" && site.wordpressAuditKey) {
      await updateRunProgress(runId, {
        phase: "starting",
        message: "Fetching audit from Enigmic Audit Helper plugin",
        updatedAt: new Date().toISOString(),
      });

      const { runWordPressPluginAudit, mergeAuditReports } = await import(
        "./wordpress-audit-worker"
      );
      const pluginResult = await runWordPressPluginAudit(
        auditUrl,
        site.wordpressAuditKey,
      );

      pluginMeta = {
        wordpress_plugin_health: pluginResult.health,
        wordpress_plugin_error: pluginResult.error,
      };

      const externalReport = await runAudit(
        {
          baseUrl: auditUrl,
          maxPages: site.maxPages,
          jsBudgetKb: site.jsBudgetKb,
          browserMode: site.browserMode,
          platform: site.platform,
          sitemapUrl: site.sitemapUrl,
          auditExcludePaths: site.auditExcludePaths,
        },
        (progress) => {
          updateRunProgress(
            runId,
            progress,
            progress.current ?? undefined,
          ).catch(console.error);
        },
      );

      if (pluginResult.report) {
        report = mergeAuditReports(externalReport, pluginResult.report);
      } else {
        report = {
          ...externalReport,
          findings: [
            ...externalReport.findings,
            {
              severity: "high" as const,
              code: "wp-plugin-unreachable",
              title: "WordPress plugin audit failed",
              detail:
                pluginResult.error ??
                "Could not reach /wp-json/enigmic/v1/audit. Check the API key and that the plugin is active.",
              url: auditUrl,
            },
          ],
          summary: {
            ...externalReport.summary,
            high: externalReport.summary.high + 1,
          },
          meta: {
            ...externalReport.meta,
            notes: [
              ...externalReport.meta.notes,
              "WordPress plugin audit failed — using external checks only.",
            ],
          },
        };
      }
    } else {
      report = await runAudit(
        {
          baseUrl: auditUrl,
          maxPages: site.maxPages,
          jsBudgetKb: site.jsBudgetKb,
          browserMode: site.browserMode,
          // The crawler has no Vercel-specific checks.
          platform: site.platform === "vercel" ? "generic" : site.platform,
          sitemapUrl: site.sitemapUrl,
          auditExcludePaths: site.auditExcludePaths,
        },
        (progress) => {
          updateRunProgress(
            runId,
            progress,
            progress.current ?? undefined,
          ).catch(console.error);
        },
      );
    }

    const { runLighthouseBatch } = await import("./lighthouse-worker");
    const lighthouseUrls = selectLighthouseUrls(
      site,
      report.findings.map((f) => f.url).filter(Boolean),
    );

    await updateRunProgress(runId, {
      phase: "lighthouse",
      message: `Running Lighthouse on ${lighthouseUrls.length} page(s)`,
      lighthouseCurrent: 0,
      lighthouseTotal: lighthouseUrls.length,
      updatedAt: new Date().toISOString(),
    });

    const lighthouseBatch = await runLighthouseBatch(
      lighthouseUrls,
      (current, total, url) => {
        updateRunProgress(runId, {
          phase: "lighthouse",
          message: `Lighthouse ${current} of ${total}`,
          lighthouseCurrent: current,
          lighthouseTotal: total,
          currentUrl: url,
          updatedAt: new Date().toISOString(),
        }).catch(console.error);
      },
    );

    const { results: lighthouseResults, errors: lighthouseErrors } =
      lighthouseBatch;

    await updateRunProgress(runId, {
      phase: "saving",
      message: "Saving results",
      updatedAt: new Date().toISOString(),
    });

    const { findings: uptimeFindings } = await executeUptimeCheck(
      siteId,
      runId,
      auditUrl,
      { deferFindings: true },
    ).catch((err) => {
      console.error("Uptime check during audit failed:", err);
      return { findings: [] as Array<{
        runId: string;
        code: string;
        severity: "blocker" | "high" | "medium";
        title: string;
        detail: string | null;
        url: string | null;
      }> };
    });

    const lighthouseFindings = findingsFromLighthouse(lighthouseResults);
    const auditFindings = report.findings.map((f) => ({
      runId,
      code: f.code,
      severity: f.severity as "blocker" | "high" | "medium",
      title: f.title,
      detail: f.detail || null,
      url: f.url || null,
    }));
    const allFindings = [
      ...auditFindings,
      ...lighthouseFindings.map((f) => ({
        runId,
        code: f.code,
        severity: f.severity,
        title: f.title,
        detail: f.detail,
        url: f.url,
      })),
      ...uptimeFindings,
    ];

    if (allFindings.length > 0) {
      await db.insert(findings).values(allFindings);
    }

    const severityCounts = countSeverities(
      dedupeFindingsForScoring(
        allFindings.map((finding) => ({
          severity: finding.severity,
          code: finding.code,
          title: finding.title,
          detail: finding.detail,
          url: finding.url,
        })),
      ),
    );
    const blockerCount = severityCounts.blocker;
    const highCount = severityCounts.high;
    const mediumCount = severityCounts.medium;

    if (lighthouseResults.length > 0) {
      await db.insert(pageResults).values(
        lighthouseResults.map((r) => ({
          runId,
          url: r.url,
          perfScore: r.perfScore,
          a11yScore: r.a11yScore,
          seoScore: r.seoScore,
          bestPracticesScore: r.bestPracticesScore,
          lcpMs: r.lcpMs,
          inpMs: r.inpMs,
          cls: r.cls,
        })),
      );
      // The waterfall is a diagnostic extra: never fail the audit over it.
      await savePageTimings(siteId, runId, lighthouseResults).catch((err) =>
        console.error("Saving page timings failed:", err),
      );
    }

    const gradedReport = buildAuditReport({
      findings: allFindings.map((finding) => ({
        severity: finding.severity,
        code: finding.code,
        title: finding.title,
        detail: finding.detail,
        url: finding.url,
      })),
      pageResults: lighthouseResults,
      meta: report.meta,
      platform: site.platform,
      pagesChecked: report.meta.pages_checked,
      jsBudgetKb: site.jsBudgetKb,
    });

    await db
      .update(auditRuns)
      .set({
        status: "completed",
        discoveryMethod: report.meta.discovery,
        pagesChecked: report.meta.pages_checked,
        blockerCount,
        highCount,
        mediumCount,
        meta: {
          ...report.meta,
          auditedUrl: auditUrl,
          sourceUrl: site.baseUrl,
          platform: site.platform,
          sitemapUrl: site.sitemapUrl ?? undefined,
          wordpressPlugin: site.platform === "wordpress" && !!site.wordpressAuditKey,
          ...pluginMeta,
          lighthousePagesRun: lighthouseResults.length,
          lighthouseErrors:
            lighthouseErrors.length > 0 ? lighthouseErrors : undefined,
          overallScore: gradedReport.overallScore,
          overallGrade: gradedReport.overallGrade,
          overallLabel: gradedReport.overallLabel,
        },
        finishedAt: new Date(),
      })
      .where(eq(auditRuns.id, runId));

    return { blockerCount, highCount, mediumCount };
  } catch (err) {
    await db
      .update(auditRuns)
      .set({
        status: "failed",
        errorMessage: err instanceof Error ? err.message : String(err),
        finishedAt: new Date(),
      })
      .where(eq(auditRuns.id, runId));
    throw err;
  }
}

export async function executeUptimeCheck(
  siteId: string,
  runId?: string,
  urlOverride?: string,
  options?: { deferFindings?: boolean },
) {
  const site = await db.query.sites.findFirst({
    where: eq(sites.id, siteId),
  });

  if (!site) {
    throw new Error(`Site ${siteId} not found`);
  }

  const checkUrl = urlOverride ?? normalizeAuditUrl(site.baseUrl);
  const result = await runUptimeCheck(checkUrl);

  await db.insert(uptimeChecks).values({
    siteId,
    runId: runId ?? null,
    isUp: result.isUp,
    statusCode: result.statusCode,
    responseMs: result.responseMs,
    sslDaysLeft: result.sslDaysLeft,
    errorMessage: result.errorMessage,
  });

  const uptimeFindings: Array<{
    runId: string;
    code: string;
    severity: "blocker" | "high" | "medium";
    title: string;
    detail: string | null;
    url: string | null;
  }> = [];

  if (result.sslDaysLeft !== null && result.sslDaysLeft <= 14 && runId) {
    uptimeFindings.push({
      runId,
      code: "ssl-expiring",
      severity: "high",
      title: `SSL certificate expires in ${result.sslDaysLeft} days`,
      detail: "Renew the TLS certificate before it expires.",
      url: checkUrl,
    });
  }

  if (!result.isUp && runId) {
    uptimeFindings.push({
      runId,
      code: "uptime-down",
      severity: "high",
      title: "Site unreachable during check",
      detail: result.errorMessage ?? `HTTP ${result.statusCode}`,
      url: checkUrl,
    });
  }

  if (!options?.deferFindings && uptimeFindings.length > 0) {
    await db.insert(findings).values(uptimeFindings);
  }

  return { result, findings: uptimeFindings };
}
