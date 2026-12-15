import { eq } from "drizzle-orm";
import { platformLabel } from "@/components/platform-select";
import {
  buildAuditReport,
  sortChecksByCriticality,
  type AuditFindingInput,
} from "@/lib/audit-report";
import { buildRecommendations } from "@/lib/audit-insights";
import { db } from "@/lib/db";
import { auditRuns } from "@/lib/db/schema";
import type { ExportData } from "./types";

function groupBrokenLinks(findings: AuditFindingInput[]) {
  const broken = findings.filter((finding) => finding.code === "link-broken");
  const byPage = new Map<string, AuditFindingInput[]>();

  for (const finding of broken) {
    const page = finding.url ?? "Unknown page";
    const current = byPage.get(page) ?? [];
    current.push(finding);
    byPage.set(page, current);
  }

  return [...byPage.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([page, pageFindings]) => ({ page, findings: pageFindings }));
}

export async function buildExportData(runId: string): Promise<ExportData | null> {
  const run = await db.query.auditRuns.findFirst({
    where: eq(auditRuns.id, runId),
    with: { findings: true, pageResults: true, site: true },
  });

  if (!run || !run.site) return null;

  const findings: AuditFindingInput[] = run.findings.map((finding) => ({
    code: finding.code,
    severity: finding.severity,
    title: finding.title,
    detail: finding.detail,
    url: finding.url,
  }));

  const pageResults = run.pageResults.map((result) => ({
    url: result.url,
    perfScore: result.perfScore,
    a11yScore: result.a11yScore,
    seoScore: result.seoScore,
    bestPracticesScore: result.bestPracticesScore,
    lcpMs: result.lcpMs,
    inpMs: result.inpMs,
    cls: result.cls,
  }));

  const report = buildAuditReport({
    findings,
    pageResults,
    meta: run.meta,
    platform: run.site.platform,
    pagesChecked: run.pagesChecked,
    jsBudgetKb: run.site.jsBudgetKb,
  });

  const failedChecks = sortChecksByCriticality(
    report.categories.flatMap((category) => category.checks),
  ).filter((check) => check.status === "fail" || check.status === "warn");

  const recommendations = buildRecommendations({
    meta: run.meta,
    pagesChecked: run.pagesChecked,
    pageResultsCount: pageResults.length,
    browserMode: run.site.browserMode,
    findingsCount: findings.length,
    platform: run.site.platform,
    sitemapUrl: run.site.sitemapUrl,
    wordpressPluginConfigured: Boolean(run.site.wordpressAuditKey),
  });

  return {
    site: {
      name: run.site.name,
      clientName: run.site.clientName,
      baseUrl: run.site.baseUrl,
      platform: run.site.platform,
      platformLabel: platformLabel(run.site.platform),
    },
    run: {
      id: run.id,
      status: run.status,
      finishedAt: run.finishedAt?.toISOString() ?? null,
      createdAt: run.createdAt.toISOString(),
      pagesChecked: run.pagesChecked,
      blockerCount: run.blockerCount,
      highCount: run.highCount,
      mediumCount: run.mediumCount,
      discoveryMethod: run.discoveryMethod,
    },
    report,
    wordpressInventory: report.wordpressInventory,
    findings,
    pageResults,
    recommendations,
    failedChecks,
    brokenLinksByPage: groupBrokenLinks(findings),
  };
}
