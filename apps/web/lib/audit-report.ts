import { healthLabel, overallScoreFromCategories } from "@/lib/audit-insights";
import { detectPluginConflicts } from "@/lib/wordpress-plugin-conflicts";
import {
  inventorySummary,
  parseWordPressInventory,
  partitionPlugins,
  type WordPressComponent,
  type WordPressInventory,
} from "@/lib/wordpress-inventory";

export type CheckStatus = "pass" | "warn" | "fail" | "na";

export type AuditCategoryId =
  | "software"
  | "performance"
  | "seo"
  | "accessibility"
  | "security"
  | "structure"
  | "platform";

export interface AuditFindingInput {
  code?: string | null;
  severity: string;
  title: string;
  detail?: string | null;
  url?: string | null;
}

export interface AuditPageResultInput {
  url: string;
  perfScore: number | null;
  a11yScore: number | null;
  seoScore: number | null;
  bestPracticesScore: number | null;
  lcpMs: number | null;
  inpMs: number | null;
  cls: number | null;
}

export interface AuditReportInput {
  findings: AuditFindingInput[];
  pageResults: AuditPageResultInput[];
  meta?: Record<string, unknown> | null;
  platform?: string | null;
  pagesChecked?: number | null;
  jsBudgetKb?: number;
}

export interface AuditCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail?: string;
  value?: string;
}

export interface AuditCategory {
  id: AuditCategoryId;
  name: string;
  score: number;
  grade: string;
  checks: AuditCheck[];
  issueCount: number;
}

export interface AuditKeyMetric {
  label: string;
  value: string;
  status: CheckStatus;
  hint?: string;
}

export interface AuditReportModel {
  overallScore: number;
  overallGrade: string;
  overallLabel: string;
  categories: AuditCategory[];
  keyMetrics: AuditKeyMetric[];
  totalIssues: number;
  primaryUrl: string | null;
  wordpressInventory: WordPressInventory | null;
}

const STATUS_ORDER: Record<CheckStatus, number> = {
  fail: 0,
  warn: 1,
  pass: 2,
  na: 3,
};

const CATEGORY_CODES: Record<AuditCategoryId, string[]> = {
  software: [
    "wp-core-outdated",
    "wp-php-outdated",
    "wp-php-needs-upgrade",
    "wp-theme-outdated",
    "wp-plugin-outdated",
    "wp-plugin-inactive",
    "wp-plugin-unreachable",
    "wp-plugin-duplicate-security",
    "wp-plugin-duplicate-cache",
    "wp-plugin-duplicate-image-optimization",
    "wp-plugin-duplicate-seo",
    "wp-plugin-duplicate-backup",
    "wp-plugin-duplicate-page-builder",
    "wp-plugin-duplicate-ssl",
    "wp-plugin-duplicate-analytics",
    "wp-plugin-duplicate-optimization",
  ],
  performance: [
    "lh-perf-poor",
    "lh-perf-needs-work",
    "cwv-lcp-poor",
    "cwv-lcp-needs-work",
    "cwv-cls-poor",
    "cwv-cls-needs-work",
    "cwv-inp-poor",
    "cwv-inp-needs-work",
    "js-oversized",
    "js-oversized-actual",
    "browser-load-failed",
    "hydration-mismatch",
    "csr-only-content",
    "console-errors",
    "requests-failed",
  ],
  seo: [
    "title-missing",
    "title-default",
    "title-duplicate",
    "description-missing",
    "og-image-missing",
    "h1-missing",
    "h1-multiple",
    "canonical-missing",
    "canonical-relative",
    "lang-missing",
    "structured-data-missing",
    "structured-data-invalid",
    "sitemap-missing",
    "robots-missing",
    "robots-no-sitemap",
    "llms-missing",
    "lh-seo-poor",
    "lh-seo-needs-work",
    "wp-sitemap-missing",
  ],
  accessibility: ["alt-missing", "lh-a11y-poor", "lh-a11y-needs-work"],
  security: [
    "ssl-expiring",
    "uptime-down",
    "sourcemap-exposed",
    "wp-debug-log-exposed",
    "wp-readme-exposed",
    "wp-user-enum",
    "wp-xmlrpc-enabled",
    "lh-best-practices",
    "wp-plugin-unreachable",
  ],
  structure: [
    "404-unknown",
    "404-soft",
    "404-wrong-status",
    "404-blank",
    "404-unbranded",
    "404-no-navigation",
    "favicon-missing",
    "page-unreachable",
    "empty-source",
    "link-broken",
  ],
  platform: [
    "wp-fingerprint-missing",
    "wp-generator-meta",
    "wf-fingerprint-missing",
    "wf-badge-visible",
    "wf-staging-link",
    "wf-generator-meta",
    "wf-robots-staging",
  ],
};

function sortChecksByCriticality(checks: AuditCheck[]): AuditCheck[] {
  return [...checks].sort((a, b) => {
    const statusDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (statusDiff !== 0) return statusDiff;
    return a.label.localeCompare(b.label);
  });
}

function componentToCheck(component: WordPressComponent): AuditCheck {
  return {
    id: `${component.type}-${component.slug ?? component.name}`,
    label:
      component.type === "core"
        ? "WordPress core"
        : component.type === "php"
          ? "PHP"
          : component.type === "theme"
            ? component.name
            : component.name,
    status: component.status,
    value: component.latestVersion
      ? `${component.version} → ${component.latestVersion}`
      : component.version,
    detail: component.detail,
  };
}

function activePluginsDetail(
  summary: ReturnType<typeof inventorySummary>,
  totalActive: number,
): string {
  if (summary.outdatedPlugins === 0) {
    return `${totalActive} active plugin${totalActive === 1 ? "" : "s"} — all up to date`;
  }

  const parts: string[] = [];
  if (summary.majorPluginUpdates > 0) {
    parts.push(
      `${summary.majorPluginUpdates} major update${summary.majorPluginUpdates === 1 ? "" : "s"} behind`,
    );
  }
  if (summary.minorPluginUpdates > 0) {
    parts.push(
      `${summary.minorPluginUpdates} minor update${summary.minorPluginUpdates === 1 ? "" : "s"}`,
    );
  }
  if (summary.patchPluginUpdates > 0) {
    parts.push(
      `${summary.patchPluginUpdates} patch update${summary.patchPluginUpdates === 1 ? "" : "s"}`,
    );
  }

  return `${totalActive} active · ${summary.outdatedPlugins} outdated (${parts.join(", ")})`;
}

function buildWordPressSoftwareChecks(
  inventory: WordPressInventory,
  findings: AuditFindingInput[],
  pluginError?: string | null,
  healthOk?: boolean,
): AuditCheck[] {
  const checks: AuditCheck[] = [];
  const unreachable = findings.some((finding) => finding.code === "wp-plugin-unreachable");
  const unreachableFinding = findings.find(
    (finding) => finding.code === "wp-plugin-unreachable",
  );
  const auditIncomplete = !inventory.pluginAuditAvailable || unreachable;

  if (auditIncomplete) {
    const errorMessage =
      unreachableFinding?.detail ??
      pluginError ??
      "Could not fetch software inventory from /wp-json/enigmic/v1/audit";

    checks.push({
      id: "wp-plugin-connection",
      label: "Audit plugin connection",
      status: "fail",
      detail: healthOk
        ? `Plugin is installed (health check passed), but the audit request failed: ${errorMessage}`
        : errorMessage,
    });

    if (!inventory.core && !inventory.php && inventory.plugins.length === 0) {
      return checks;
    }
  } else {
    checks.push({
      id: "wp-plugin-connection",
      label: "Audit plugin connection",
      status: "pass",
      detail: "Enigmic Audit Helper returned a full software inventory",
    });
  }

  for (const conflict of detectPluginConflicts(inventory.plugins)) {
    checks.push({
      id: `duplicate-${conflict.id}`,
      label: conflict.label,
      status: conflict.status,
      value: `${conflict.plugins.length} active`,
      detail: conflict.detail,
    });
  }

  if (inventory.core) checks.push(componentToCheck(inventory.core));
  if (inventory.php) checks.push(componentToCheck(inventory.php));
  if (inventory.activeTheme) checks.push(componentToCheck(inventory.activeTheme));

  const { active, inactive } = partitionPlugins(inventory.plugins);
  const summary = inventorySummary(inventory);

  if (active.length > 0) {
    let status: CheckStatus = "pass";
    if (summary.majorPluginUpdates > 0) status = "fail";
    else if (summary.outdatedPlugins > 0) status = "warn";

    checks.push({
      id: "wp-plugins-active",
      label: "Active plugins",
      status,
      value: String(active.length),
      detail: activePluginsDetail(summary, active.length),
    });
  }

  if (inactive.length > 0) {
    checks.push({
      id: "wp-plugins-inactive",
      label: "Inactive plugins",
      status: "warn",
      value: String(inactive.length),
      detail:
        summary.inactiveOutdatedPlugins > 0
          ? `${inactive.length} not loaded on the site (${summary.inactiveOutdatedPlugins} also outdated). Remove unused plugins to reduce attack surface and admin clutter.`
          : `${inactive.length} not loaded on the site. Remove unused plugins to reduce attack surface and admin clutter.`,
    });
  }

  return checks;
}

function brokenLinkStats(
  meta: Record<string, unknown> | null,
  findings: AuditFindingInput[],
) {
  const brokenLinkFindings = findings.filter((f) => f.code === "link-broken");
  const brokenLinks =
    typeof meta?.broken_links === "number"
      ? meta.broken_links
      : brokenLinkFindings.length;
  const linksChecked =
    typeof meta?.links_checked === "number" ? meta.links_checked : null;
  const pagesWithBrokenLinks =
    typeof meta?.pages_with_broken_links === "number"
      ? meta.pages_with_broken_links
      : new Set(
          brokenLinkFindings
            .map((finding) => finding.url)
            .filter((url): url is string => Boolean(url)),
        ).size;

  return { brokenLinks, linksChecked, pagesWithBrokenLinks };
}

function buildWordPressKeyMetrics(
  inventory: WordPressInventory | null,
  findings: AuditFindingInput[],
  pagesChecked: number | null,
  meta: Record<string, unknown> | null,
): AuditKeyMetric[] {
  const scoredFindings = dedupeFindingsForScoring(findings);

  if (!inventory) {
    const blockerCount = scoredFindings.filter((f) => f.severity === "blocker").length;
    const highCount = scoredFindings.filter((f) => f.severity === "high").length;
    const mediumCount = scoredFindings.filter((f) => f.severity === "medium").length;

    return [
      {
        label: "WordPress audit",
        value: "No data",
        status: "fail",
        hint: "Plugin connected but inventory missing — verify API key",
      },
      {
        label: "Pages scanned",
        value: pagesChecked != null ? String(pagesChecked) : "—",
        status: pagesChecked == null ? "na" : pagesChecked <= 1 ? "warn" : "pass",
        hint: "URLs checked in this audit",
      },
      {
        label: "Issues found",
        value: String(scoredFindings.length),
        status:
          scoredFindings.length === 0
            ? "pass"
            : blockerCount > 0 || highCount > 0
              ? "fail"
              : "warn",
        hint: `${blockerCount} critical · ${highCount} high · ${mediumCount} medium`,
      },
    ];
  }

  const summary = inventorySummary(inventory);
  const { brokenLinks, linksChecked, pagesWithBrokenLinks } = brokenLinkStats(
    meta,
    findings,
  );
  const blockerCount = scoredFindings.filter((f) => f.severity === "blocker").length;
  const highCount = scoredFindings.filter((f) => f.severity === "high").length;
  const mediumCount = scoredFindings.filter((f) => f.severity === "medium").length;

  return [
    {
      label: "WordPress",
      value: inventory.core?.version ?? "—",
      status: inventory.core?.updateAvailable ? "fail" : inventory.core ? "pass" : "na",
      hint: inventory.core?.updateAvailable
        ? "Core update available"
        : inventory.core
          ? "Core is up to date"
          : "Version not reported",
    },
    {
      label: "PHP",
      value: inventory.php?.version ?? "—",
      status: inventory.php?.status ?? "na",
      hint: inventory.php?.detail ?? "PHP version not reported",
    },
    {
      label: "Plugin updates",
      value: String(summary.outdatedPlugins),
      status:
        summary.majorPluginUpdates > 0
          ? "fail"
          : summary.outdatedPlugins > 0
            ? "warn"
            : inventory.plugins.length > 0
              ? "pass"
              : "na",
      hint:
        summary.outdatedPlugins > 0
          ? [
              summary.majorPluginUpdates > 0
                ? `${summary.majorPluginUpdates} major`
                : null,
              summary.minorPluginUpdates > 0
                ? `${summary.minorPluginUpdates} minor`
                : null,
              summary.patchPluginUpdates > 0
                ? `${summary.patchPluginUpdates} patch`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")
          : inventory.plugins.length > 0
            ? "All active plugins are up to date"
            : "No plugin inventory returned",
    },
    {
      label: "Inactive plugins",
      value: String(summary.inactivePlugins),
      status: summary.inactivePlugins > 0 ? "warn" : "pass",
      hint:
        summary.inactivePlugins > 0
          ? "Installed but not loaded — consider removing"
          : "No inactive plugins",
    },
    {
      label: "Theme",
      value: inventory.activeTheme?.version ?? "—",
      status: inventory.activeTheme?.updateAvailable
        ? "warn"
        : inventory.activeTheme
          ? "pass"
          : "na",
      hint: inventory.activeTheme?.name ?? "Active theme not reported",
    },
    {
      label: "Broken links",
      value: linksChecked != null ? String(brokenLinks) : "—",
      status:
        brokenLinks > 0
          ? "fail"
          : linksChecked != null && linksChecked > 0
            ? "pass"
            : "na",
      hint:
        brokenLinks > 0
          ? `On ${pagesWithBrokenLinks} scanned page${pagesWithBrokenLinks === 1 ? "" : "s"} (${linksChecked ?? 0} checked)`
          : linksChecked != null
            ? `${linksChecked} links checked on live pages`
            : "Checked during page scan",
    },
    {
      label: "Issues found",
      value: String(scoredFindings.length),
      status:
        scoredFindings.length === 0
          ? "pass"
          : blockerCount > 0 || highCount > 0
            ? "fail"
            : "warn",
      hint: `${blockerCount} critical · ${highCount} high · ${mediumCount} medium`,
    },
  ];
}

function reorderCategories(
  categories: AuditCategory[],
  platform: string | null | undefined,
  hasWordPressInventory: boolean,
): AuditCategory[] {
  if (platform !== "wordpress" || !hasWordPressInventory) {
    return categories;
  }

  const order: AuditCategoryId[] = [
    "software",
    "security",
    "platform",
    "seo",
    "structure",
    "accessibility",
    "performance",
  ];

  return [...categories].sort(
    (a, b) => order.indexOf(a.id) - order.indexOf(b.id),
  );
}

function scoreToGrade(score: number): string {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 50) return "D";
  return "F";
}

function gradeColorClass(grade: string): string {
  if (grade === "A") return "text-green-700 dark:text-green-400";
  if (grade === "B") return "text-emerald-700 dark:text-emerald-400";
  if (grade === "C") return "text-amber-700 dark:text-amber-400";
  if (grade === "D") return "text-orange-700 dark:text-orange-400";
  return "text-red-700 dark:text-red-400";
}

function gradeBgClass(grade: string): string {
  if (grade === "A") return "border-green-500/30 bg-green-500/10";
  if (grade === "B") return "border-emerald-500/30 bg-emerald-500/10";
  if (grade === "C") return "border-amber-500/30 bg-amber-500/10";
  if (grade === "D") return "border-orange-500/30 bg-orange-500/10";
  return "border-red-500/30 bg-red-500/10";
}

function statusFromScore(score: number | null): CheckStatus {
  if (score == null) return "na";
  if (score >= 90) return "pass";
  if (score >= 50) return "warn";
  return "fail";
}

function statusFromThreshold(
  value: number | null,
  passMax: number,
  warnMax: number,
  lowerIsBetter = true,
): CheckStatus {
  if (value == null) return "na";
  if (lowerIsBetter) {
    if (value <= passMax) return "pass";
    if (value <= warnMax) return "warn";
    return "fail";
  }
  if (value >= passMax) return "pass";
  if (value >= warnMax) return "warn";
  return "fail";
}

function hasCode(findings: AuditFindingInput[], codes: string[]): boolean {
  const set = new Set(codes);
  return findings.some((f) => f.code && set.has(f.code));
}

function findingsForCategory(
  findings: AuditFindingInput[],
  categoryId: AuditCategoryId,
): AuditFindingInput[] {
  const codes = new Set(CATEGORY_CODES[categoryId]);
  return findings.filter((f) => f.code && codes.has(f.code));
}

function worstStatus(statuses: CheckStatus[]): CheckStatus {
  if (statuses.includes("fail")) return "fail";
  if (statuses.includes("warn")) return "warn";
  if (statuses.includes("pass")) return "pass";
  return "na";
}

function severityPenalty(severity: string): number {
  if (severity === "blocker") return 25;
  if (severity === "high") return 10;
  return 3;
}

const SEVERITY_RANK = { blocker: 3, high: 2, medium: 1 };

/** Browser checks repeat on each crawled URL; dedupe by message body for scoring. */
const BROWSER_DEDUPE_BY_DETAIL_CODES = new Set([
  "console-errors",
  "requests-failed",
  "hydration-mismatch",
  "browser-load-failed",
  "js-oversized-actual",
  "csr-only-content",
]);

export function normalizeBrowserFindingDetail(
  detail: string | null | undefined,
): string {
  if (!detail) return "";
  return detail
    .split(/\n\s*/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !line.startsWith(
          "Constant Contact signup URL looks misconfigured",
        ),
    )
    .join("\n")
    .trim();
}

function dedupeKeyForScoring(finding: AuditFindingInput): string {
  const code = finding.code ?? finding.title;
  if (finding.code && BROWSER_DEDUPE_BY_DETAIL_CODES.has(finding.code)) {
    return `${finding.code}::${normalizeBrowserFindingDetail(finding.detail)}`;
  }
  return code;
}

function pickHigherSeverity(
  a: AuditFindingInput,
  b: AuditFindingInput,
): AuditFindingInput {
  const aRank = SEVERITY_RANK[a.severity as keyof typeof SEVERITY_RANK] ?? 0;
  const bRank = SEVERITY_RANK[b.severity as keyof typeof SEVERITY_RANK] ?? 0;
  return bRank > aRank ? b : a;
}

/**
 * Collapse repeated findings for grades and issue counts.
 * Most codes dedupe once per audit; browser findings dedupe when the message is identical.
 */
export function dedupeFindingsForScoring(
  findings: AuditFindingInput[],
): AuditFindingInput[] {
  const byKey = new Map<string, AuditFindingInput>();
  for (const finding of findings) {
    const key = dedupeKeyForScoring(finding);
    const existing = byKey.get(key);
    byKey.set(key, existing ? pickHigherSeverity(finding, existing) : finding);
  }
  return [...byKey.values()];
}

function groupBrowserFindingsByContent(findings: AuditFindingInput[]) {
  const groups = new Map<
    string,
    { finding: AuditFindingInput; pages: string[] }
  >();
  for (const finding of findings) {
    const code = finding.code ?? "";
    const key = BROWSER_DEDUPE_BY_DETAIL_CODES.has(code)
      ? `${code}::${normalizeBrowserFindingDetail(finding.detail)}`
      : `${code}::${finding.url ?? finding.title}`;
    const page = formatAuditPageUrl(finding.url);
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, { finding, pages: [page] });
      continue;
    }
    if (!existing.pages.includes(page)) {
      existing.pages.push(page);
    }
    existing.finding = pickHigherSeverity(finding, existing.finding);
  }
  return [...groups.values()];
}

function categoryScore(
  categoryFindings: AuditFindingInput[],
  lighthouseBlend?: number | null,
  lighthouseWeight = 0.4,
): number {
  const deduped = dedupeFindingsForScoring(categoryFindings);
  let score = 100;
  for (const finding of deduped) {
    score -= severityPenalty(finding.severity);
  }
  if (lighthouseBlend != null) {
    const findingWeight = 1 - lighthouseWeight;
    score = Math.round(score * findingWeight + lighthouseBlend * lighthouseWeight);
  }
  return Math.max(0, Math.min(100, score));
}

function avgMetric(
  pageResults: AuditPageResultInput[],
  key: keyof AuditPageResultInput,
): number | null {
  const values = pageResults
    .map((result) => result[key])
    .filter((value): value is number => typeof value === "number");
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function primaryPage(pageResults: AuditPageResultInput[]): AuditPageResultInput | null {
  return pageResults[0] ?? null;
}

function formatMs(ms: number | null): string | undefined {
  if (ms == null) return undefined;
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms)}ms`;
}

function formatKb(kb: number | null): string | undefined {
  if (kb == null) return undefined;
  return `${Math.round(kb)} KB`;
}

function formatAuditPageUrl(url: string | null | undefined): string {
  if (!url) return "Unknown page";
  try {
    const parsed = new URL(url);
    const path = parsed.pathname || "/";
    return path === "/" ? parsed.hostname : `${parsed.hostname}${path}`;
  } catch {
    return url.replace(/^https?:\/\//, "");
  }
}

function buildBrowserConsoleCheck(findings: AuditFindingInput[]): AuditCheck {
  const codes = ["console-errors", "requests-failed", "hydration-mismatch"];
  const matches = findings.filter((f) => f.code && codes.includes(f.code));
  if (matches.length === 0) {
    return {
      id: "browser-errors",
      label: "Browser console errors",
      status: "pass",
      detail: "No console errors detected during browser load",
    };
  }

  const groups = groupBrowserFindingsByContent(matches);
  const worst = groups.reduce((best, current) => {
    return pickHigherSeverity(current.finding, best);
  }, groups[0].finding);

  const detail = groups
    .map(({ finding, pages }) => {
      const messages =
        finding.detail?.split("\n    ").filter(Boolean).join(" · ") ??
        finding.title;
      const pageNote =
        pages.length > 1
          ? `Same on ${pages.length} pages: ${pages.join(", ")}`
          : pages[0];
      return pages.length > 1 ? `${messages}\n  (${pageNote})` : `${pages[0]}: ${messages}`;
    })
    .join("\n");

  const pagesAffected = new Set(
    matches.map((finding) => formatAuditPageUrl(finding.url)),
  ).size;

  return {
    id: "browser-errors",
    label: "Browser console errors",
    status: worst.severity === "medium" ? "warn" : "fail",
    detail,
    value:
      groups.length === pagesAffected
        ? `${groups.length} issue${groups.length === 1 ? "" : "s"}`
        : `${groups.length} issue${groups.length === 1 ? "" : "s"} · ${pagesAffected} pages`,
  };
}

function checkFromFinding(
  id: string,
  label: string,
  findingCodes: string[],
  findings: AuditFindingInput[],
  passDetail = "No issues detected",
): AuditCheck {
  const matches = findings.filter((f) => f.code && findingCodes.includes(f.code));
  if (matches.length === 0) {
    return { id, label, status: "pass", detail: passDetail };
  }
  const worst = matches.reduce((best, current) => {
    const rank = { blocker: 3, high: 2, medium: 1 };
    return (rank[current.severity as keyof typeof rank] ?? 0) >
      (rank[best.severity as keyof typeof rank] ?? 0)
      ? current
      : best;
  }, matches[0]);
  return {
    id,
    label,
    status: worst.severity === "medium" ? "warn" : "fail",
    detail: worst.title,
    value: matches.length > 1 ? `${matches.length} issues` : undefined,
  };
}

function buildPerformanceChecks(
  findings: AuditFindingInput[],
  pageResults: AuditPageResultInput[],
  meta: Record<string, unknown> | null,
  jsBudgetKb: number,
): AuditCheck[] {
  const primary = primaryPage(pageResults);
  const avgPerf = avgMetric(pageResults, "perfScore");

  const lcpStatus = statusFromThreshold(primary?.lcpMs ?? null, 2500, 4000);
  const clsStatus = statusFromThreshold(primary?.cls ?? null, 0.1, 0.25);
  const inpStatus = statusFromThreshold(primary?.inpMs ?? null, 200, 500);

  const jsKb = typeof meta?.js_kb === "number" ? meta.js_kb : null;
  const scriptsChecked =
    typeof meta?.scripts_checked === "number" ? meta.scripts_checked : null;
  const jsKbStatic =
    typeof meta?.js_kb_static === "number" ? meta.js_kb_static : null;
  const jsKbBrowser =
    typeof meta?.js_kb_browser === "number" ? meta.js_kb_browser : null;
  const jsBudgetFinding = findings.find(
    (f) => f.code === "js-oversized" || f.code === "js-oversized-actual",
  );
  const jsStatus =
    jsBudgetFinding?.severity === "high" ||
    (jsKb != null && jsKb > jsBudgetKb && !jsBudgetFinding)
      ? "fail"
      : jsBudgetFinding
        ? "warn"
        : jsKb != null && (jsKb > 0 || (scriptsChecked ?? 0) > 0)
          ? "pass"
          : "na";
  const jsDetail =
    jsStatus === "pass"
      ? `Total JS is within the ${jsBudgetKb} KB budget`
      : jsStatus === "warn"
        ? `JavaScript is above the ${jsBudgetKb} KB maintenance budget (see PSI for lab score context)`
        : jsStatus === "fail"
          ? `JavaScript exceeds the ${jsBudgetKb} KB budget`
          : jsKbBrowser != null &&
              jsKbBrowser > 0 &&
              jsKbStatic != null &&
              jsKbStatic !== jsKbBrowser
            ? `Static HTML estimate ${Math.round(jsKbStatic)} KB · browser transfer ${Math.round(jsKbBrowser)} KB`
            : "Measured during script analysis";

  return [
    {
      id: "load-speed",
      label: "Page load speed",
      status: lcpStatus,
      value: formatMs(primary?.lcpMs ?? null),
      detail:
        lcpStatus === "pass"
          ? "Main content loads quickly"
          : lcpStatus === "warn"
            ? "Main content is slow to appear"
            : lcpStatus === "fail"
              ? "Main content takes too long to load"
              : "Run an audit to measure load speed",
    },
    {
      id: "layout-stability",
      label: "Layout stability",
      status: clsStatus,
      value: primary?.cls != null ? primary.cls.toFixed(2) : undefined,
      detail:
        clsStatus === "pass"
          ? "Page layout stays stable while loading"
          : clsStatus === "warn"
            ? "Some unexpected layout shifts detected"
            : clsStatus === "fail"
              ? "Significant layout shifts hurt usability"
              : "Not measured yet",
    },
    {
      id: "interactivity",
      label: "Page responsiveness",
      status: inpStatus,
      value: formatMs(primary?.inpMs ?? null),
      detail:
        inpStatus === "pass"
          ? "Page responds quickly to clicks and taps"
          : inpStatus === "warn"
            ? "Interactions feel slightly sluggish"
            : inpStatus === "fail"
              ? "Page is slow to respond to input"
              : "Not measured yet",
    },
    {
      id: "javascript-size",
      label: "JavaScript size",
      status: jsStatus,
      value: formatKb(jsKb),
      detail: jsDetail,
    },
    {
      id: "performance-score",
      label: "Overall performance",
      status: statusFromScore(avgPerf),
      value: avgPerf != null ? `${Math.round(avgPerf)}%` : undefined,
      detail:
        avgPerf != null
          ? "Based on automated performance testing"
          : "Performance testing did not complete",
    },
    buildBrowserConsoleCheck(findings),
    checkFromFinding(
      "browser-load",
      "Browser page load",
      ["browser-load-failed"],
      findings,
      "Page loaded in the browser for console and transfer checks",
    ),
  ];
}

function buildSeoChecks(
  findings: AuditFindingInput[],
  pageResults: AuditPageResultInput[],
): AuditCheck[] {
  const avgSeo = avgMetric(pageResults, "seoScore");

  return [
    checkFromFinding("sitemap", "Sitemap available", ["sitemap-missing", "wp-sitemap-missing"], findings),
    checkFromFinding(
      "titles",
      "Page titles",
      ["title-missing", "title-default", "title-duplicate"],
      findings,
    ),
    checkFromFinding("descriptions", "Meta descriptions", ["description-missing"], findings),
    checkFromFinding("canonical", "Canonical URLs", ["canonical-missing", "canonical-relative"], findings),
    checkFromFinding("social-preview", "Social link previews", ["og-image-missing"], findings),
    checkFromFinding("headings", "Primary heading (H1)", ["h1-missing", "h1-multiple"], findings),
    checkFromFinding(
      "structured-data",
      "Structured data",
      ["structured-data-missing", "structured-data-invalid"],
      findings,
    ),
    {
      id: "seo-score",
      label: "Search optimization",
      status: statusFromScore(avgSeo),
      value: avgSeo != null ? `${Math.round(avgSeo)}%` : undefined,
      detail:
        avgSeo != null
          ? "Based on SEO best-practice checks"
          : "SEO testing did not complete",
    },
  ];
}

function buildAccessibilityChecks(
  findings: AuditFindingInput[],
  pageResults: AuditPageResultInput[],
): AuditCheck[] {
  const avgA11y = avgMetric(pageResults, "a11yScore");

  return [
    checkFromFinding("alt-text", "Image alt text", ["alt-missing"], findings),
    checkFromFinding("headings-a11y", "Heading structure", ["h1-missing"], findings),
    {
      id: "accessibility-score",
      label: "Accessibility compliance",
      status: statusFromScore(avgA11y),
      value: avgA11y != null ? `${Math.round(avgA11y)}%` : undefined,
      detail:
        avgA11y != null
          ? "Based on accessibility best-practice checks"
          : "Accessibility testing did not complete",
    },
  ];
}

function buildSecurityChecks(
  findings: AuditFindingInput[],
  pageResults: AuditPageResultInput[],
  meta: Record<string, unknown> | null,
): AuditCheck[] {
  const avgBest = avgMetric(pageResults, "bestPracticesScore");
  const pluginHealth = meta?.wordpress_plugin_health;
  const pluginOk =
    typeof pluginHealth === "object" &&
    pluginHealth != null &&
    (pluginHealth as { ok?: boolean }).ok === true;

  const checks: AuditCheck[] = [
    checkFromFinding("site-online", "Site reachable", ["uptime-down", "page-unreachable"], findings),
    checkFromFinding("ssl", "SSL certificate", ["ssl-expiring"], findings, "Certificate looks healthy"),
    checkFromFinding(
      "source-maps",
      "Source maps hidden",
      ["sourcemap-exposed"],
      findings,
      "Source maps are not publicly exposed",
    ),
    checkFromFinding(
      "debug-log",
      "Debug logs protected",
      ["wp-debug-log-exposed"],
      findings,
      "No public debug.log found",
    ),
    checkFromFinding(
      "wp-hardening",
      "WordPress hardening",
      ["wp-readme-exposed", "wp-user-enum", "wp-xmlrpc-enabled"],
      findings,
      "No common WordPress exposure issues",
    ),
    {
      id: "security-practices",
      label: "Security best practices",
      status: statusFromScore(avgBest),
      value: avgBest != null ? `${Math.round(avgBest)}%` : undefined,
      detail:
        avgBest != null
          ? "HTTPS, headers, and modern web practices"
          : "Security scan did not complete",
    },
  ];

  if (meta?.wordpressPlugin === true || meta?.wordpress_plugin === true) {
    checks.push({
      id: "wp-plugin",
      label: "WordPress plugin audit",
      status: pluginOk
        ? hasCode(findings, ["wp-plugin-unreachable"])
          ? "warn"
          : "pass"
        : "fail",
      detail: pluginOk
        ? "Internal WordPress audit completed via Enigmic Audit Helper"
        : "Could not reach the WordPress audit plugin",
    });
  }

  return checks;
}

function buildStructureChecks(
  findings: AuditFindingInput[],
  pagesChecked: number | null,
  meta: Record<string, unknown> | null,
): AuditCheck[] {
  const brokenLinkFindings = findings.filter((f) => f.code === "link-broken");
  const pagesWithBrokenLinks =
    typeof meta?.pages_with_broken_links === "number"
      ? meta.pages_with_broken_links
      : new Set(
          brokenLinkFindings
            .map((finding) => finding.url)
            .filter((url): url is string => Boolean(url)),
        ).size;
  const linksChecked =
    typeof meta?.links_checked === "number" ? meta.links_checked : null;
  const brokenLinks =
    typeof meta?.broken_links === "number"
      ? meta.broken_links
      : brokenLinkFindings.length;

  const checks: AuditCheck[] = [
    {
      id: "broken-links",
      label: "Broken links on live pages",
      status:
        brokenLinks > 0 ? "fail" : linksChecked != null && linksChecked > 0 ? "pass" : "na",
      value: brokenLinks > 0 ? String(brokenLinks) : linksChecked != null ? "0" : undefined,
      detail:
        brokenLinks > 0
          ? `${brokenLinks} broken link${brokenLinks === 1 ? "" : "s"} across ${pagesWithBrokenLinks} page${pagesWithBrokenLinks === 1 ? "" : "s"} (${linksChecked ?? 0} links checked)`
          : linksChecked != null
            ? `Checked ${linksChecked} links across scanned pages — none were broken`
            : "Link checking runs during page scans",
    },
    checkFromFinding(
      "404-page",
      "404 error page",
      ["404-soft", "404-blank", "404-unbranded", "404-no-navigation", "404-wrong-status", "404-unknown"],
      findings,
      "Custom 404 page is configured",
    ),
    checkFromFinding("favicon", "Favicon", ["favicon-missing"], findings),
    checkFromFinding("robots", "robots.txt", ["robots-missing", "robots-no-sitemap"], findings),
    {
      id: "pages-scanned",
      label: "Pages scanned",
      status:
        pagesChecked == null
          ? "na"
          : pagesChecked <= 1
            ? "warn"
            : "pass",
      value: pagesChecked != null ? String(pagesChecked) : undefined,
      detail:
        pagesChecked == null
          ? "Page count not recorded"
          : pagesChecked <= 1
            ? "Only one page was scanned — add a sitemap for broader coverage"
            : `${pagesChecked} pages checked during the audit`,
    },
    checkFromFinding(
      "rendered-content",
      "Content visible to crawlers",
      ["empty-source", "csr-only-content"],
      findings,
    ),
  ];

  return checks;
}

function buildPlatformChecks(
  findings: AuditFindingInput[],
  platform: string | null | undefined,
): AuditCheck[] {
  if (platform === "wordpress") {
    return [
      checkFromFinding(
        "wp-assets",
        "WordPress detected",
        ["wp-fingerprint-missing"],
        findings,
        "WordPress assets found on scanned pages",
      ),
      checkFromFinding(
        "wp-version-meta",
        "Version fingerprinting",
        ["wp-generator-meta"],
        findings,
        "WordPress version is not exposed in HTML",
      ),
    ];
  }

  if (platform === "webflow") {
    return [
      checkFromFinding(
        "wf-assets",
        "Webflow detected",
        ["wf-fingerprint-missing"],
        findings,
        "Webflow assets found on scanned pages",
      ),
      checkFromFinding(
        "wf-badge",
        "Branding badge removed",
        ["wf-badge-visible"],
        findings,
        "No Made in Webflow badge on production",
      ),
      checkFromFinding(
        "wf-staging",
        "No staging links",
        ["wf-staging-link", "wf-robots-staging"],
        findings,
        "Production HTML does not reference webflow.io",
      ),
    ];
  }

  return [];
}

function buildCategory(
  id: AuditCategoryId,
  name: string,
  checks: AuditCheck[],
  findings: AuditFindingInput[],
  lighthouseBlend?: number | null,
): AuditCategory | null {
  if (checks.length === 0) return null;

  const categoryFindings = findingsForCategory(findings, id);
  const dedupedFindings = dedupeFindingsForScoring(categoryFindings);
  const lighthouseWeight = id === "performance" ? 0.65 : 0.4;
  const score = categoryScore(
    categoryFindings,
    lighthouseBlend,
    lighthouseWeight,
  );
  const grade = scoreToGrade(score);
  const issueCount = dedupedFindings.length;

  return {
    id,
    name,
    score,
    grade,
    checks: sortChecksByCriticality(checks),
    issueCount,
  };
}

export function buildAuditReport(input: AuditReportInput): AuditReportModel {
  const meta = input.meta ?? null;
  const jsBudgetKb = input.jsBudgetKb ?? 300;
  const primary = primaryPage(input.pageResults);
  const healthRecord =
    meta && typeof meta.wordpress_plugin_health === "object"
      ? (meta.wordpress_plugin_health as Record<string, unknown>)
      : null;
  const wordpressInventory = parseWordPressInventory(meta, healthRecord);
  const pluginError =
    typeof meta?.wordpress_plugin_error === "string"
      ? meta.wordpress_plugin_error
      : null;
  const healthOk =
    healthRecord?.ok === true ||
    healthRecord?.installed === true;
  const pluginConnected =
    meta?.wordpressPlugin === true ||
    meta?.wordpress_plugin === true ||
    wordpressInventory != null;
  const hasWordPressInventory =
    input.platform === "wordpress" && pluginConnected;

  const software =
    hasWordPressInventory
      ? buildCategory(
          "software",
          "Software & updates",
          wordpressInventory
            ? buildWordPressSoftwareChecks(
                wordpressInventory,
                input.findings,
                pluginError,
                healthOk,
              )
            : [
                checkFromFinding(
                  "wp-plugin-connection",
                  "Audit plugin connection",
                  ["wp-plugin-unreachable"],
                  input.findings,
                  "Enigmic Audit Helper responded successfully",
                ),
                {
                  id: "wp-inventory-missing",
                  label: "Software inventory",
                  status: "fail",
                  detail:
                    "The WordPress plugin is configured, but no version data was returned. Check the API key in site settings and run a new audit.",
                },
              ],
          input.findings,
        )
      : null;

  const performance = buildCategory(
    "performance",
    "Performance",
    buildPerformanceChecks(input.findings, input.pageResults, meta, jsBudgetKb),
    input.findings,
    avgMetric(input.pageResults, "perfScore"),
  );

  const seo = buildCategory(
    "seo",
    "SEO",
    buildSeoChecks(input.findings, input.pageResults),
    input.findings,
    avgMetric(input.pageResults, "seoScore"),
  );

  const accessibility = buildCategory(
    "accessibility",
    "Accessibility",
    buildAccessibilityChecks(input.findings, input.pageResults),
    input.findings,
    avgMetric(input.pageResults, "a11yScore"),
  );

  const security = buildCategory(
    "security",
    "Security",
    buildSecurityChecks(input.findings, input.pageResults, meta),
    input.findings,
    avgMetric(input.pageResults, "bestPracticesScore"),
  );

  const structure = buildCategory(
    "structure",
    "Site structure",
    buildStructureChecks(input.findings, input.pagesChecked ?? null, meta),
    input.findings,
  );

  const platformChecks = buildPlatformChecks(input.findings, input.platform);
  const platform =
    platformChecks.length > 0
      ? buildCategory(
          "platform",
          input.platform === "webflow" ? "Webflow" : "WordPress setup",
          platformChecks,
          input.findings,
        )
      : null;

  const categories = reorderCategories(
    [software, performance, seo, accessibility, security, structure, platform].filter(
      (category): category is AuditCategory => category != null,
    ),
    input.platform,
    hasWordPressInventory,
  );

  const scoredFindings = dedupeFindingsForScoring(input.findings);
  const blockerCount = scoredFindings.filter((f) => f.severity === "blocker").length;
  const highCount = scoredFindings.filter((f) => f.severity === "high").length;
  const mediumCount = scoredFindings.filter((f) => f.severity === "medium").length;

  const overallScore = overallScoreFromCategories(
    categories.map((category) => category.score),
  );

  const keyMetrics: AuditKeyMetric[] = hasWordPressInventory
    ? buildWordPressKeyMetrics(
        wordpressInventory,
        input.findings,
        input.pagesChecked ?? null,
        meta,
      )
    : (() => {
        const { brokenLinks, linksChecked, pagesWithBrokenLinks } =
          brokenLinkStats(meta, input.findings);

        return [
        {
          label: "Load time",
          value: formatMs(primary?.lcpMs ?? null) ?? "—",
          status: statusFromThreshold(primary?.lcpMs ?? null, 2500, 4000),
          hint: "Time until main content appears",
        },
        {
          label: "Broken links",
          value: linksChecked != null ? String(brokenLinks) : "—",
          status:
            brokenLinks > 0
              ? "fail"
              : linksChecked != null && linksChecked > 0
                ? "pass"
                : "na",
          hint:
            brokenLinks > 0
              ? `On ${pagesWithBrokenLinks} scanned page${pagesWithBrokenLinks === 1 ? "" : "s"}`
              : linksChecked != null
                ? `${linksChecked} links checked on live pages`
                : "Checked during page scan",
        },
        {
          label: "JavaScript",
          value:
            typeof meta?.js_kb === "number"
              ? `${Math.round(meta.js_kb)} KB`
              : "—",
          status:
            typeof meta?.js_kb === "number" && meta.js_kb > jsBudgetKb
              ? "fail"
              : typeof meta?.js_kb === "number"
                ? "pass"
                : "na",
          hint: `Budget: ${jsBudgetKb} KB`,
        },
        {
          label: "Pages scanned",
          value:
            input.pagesChecked != null ? String(input.pagesChecked) : "—",
          status:
            input.pagesChecked == null
              ? "na"
              : input.pagesChecked <= 1
                ? "warn"
                : "pass",
          hint: "URLs checked in this audit",
        },
        {
          label: "Issues found",
          value: String(scoredFindings.length),
          status:
            scoredFindings.length === 0
              ? "pass"
              : blockerCount > 0 || highCount > 0
                ? "fail"
                : "warn",
          hint: `${blockerCount} critical · ${highCount} high · ${mediumCount} medium`,
        },
      ];
      })();

  return {
    overallScore,
    overallGrade: scoreToGrade(overallScore),
    overallLabel: healthLabel(overallScore),
    categories,
    keyMetrics,
    totalIssues: scoredFindings.length,
    primaryUrl: primary?.url ?? null,
    wordpressInventory,
  };
}

export {
  scoreToGrade,
  gradeColorClass,
  gradeBgClass,
  worstStatus,
  sortChecksByCriticality,
};
