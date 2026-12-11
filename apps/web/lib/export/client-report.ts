import type { AuditCategory, AuditCheck, AuditFindingInput } from "@/lib/audit-report";
import type { WordPressInventory } from "@/lib/wordpress-inventory";
import {
  filterActionableChecks,
  filterActionableFindings,
  isMaintainerActionableCheck,
} from "./maintainer-actionable";
import { appendPluginSuggestion, suggestPluginForIssue } from "./plugin-suggestions";
import type { ExportData } from "./types";

export type ClientIssuePriority = "critical" | "important";

export interface ClientReportIssue {
  title: string;
  detail?: string;
  priority: ClientIssuePriority;
  url?: string | null;
  issueKey?: string;
  pluginSuggestion?: string;
}

export interface ClientReportSection {
  id: string;
  title: string;
  grade: string;
  score: number;
  status: "good" | "attention" | "urgent";
  summary: string;
  issues: ClientReportIssue[];
}

export interface ClientReport {
  executiveSummary: string;
  overallHeadline: string;
  atAGlance: Array<{ label: string; value: string; note?: string }>;
  sections: ClientReportSection[];
  priorityActions: ClientReportIssue[];
  nextSteps: string[];
}

function actionableChecksForSection(
  category: AuditCategory,
  findings: AuditFindingInput[],
): AuditCheck[] {
  return filterActionableChecks(category.checks, findings).filter(
    (check) => check.status === "fail" || check.status === "warn",
  );
}

function sectionStatus(
  category: AuditCategory,
  findings: AuditFindingInput[],
): ClientReportSection["status"] {
  const actionable = actionableChecksForSection(category, findings);
  const hasFail = actionable.some((check) => check.status === "fail");
  if (hasFail) return "urgent";
  const hasWarn = actionable.some((check) => check.status === "warn");
  if (hasWarn) return "attention";
  return "good";
}

function statusPhrase(status: ClientReportSection["status"]): string {
  if (status === "good") return "in good shape";
  if (status === "attention") return "needs some attention";
  return "needs urgent attention";
}

function buildSectionSummary(
  category: AuditCategory,
  findings: AuditFindingInput[],
): string {
  const status = sectionStatus(category, findings);
  const actionable = actionableChecksForSection(category, findings);
  const fails = actionable.filter((check) => check.status === "fail");
  const warns = actionable.filter((check) => check.status === "warn");

  if (status === "good") {
    return `${category.name} is in good shape (grade ${category.grade}). No significant problems were found in this area.`;
  }

  const parts: string[] = [];
  if (fails.length > 0) {
    parts.push(
      `${fails.length} ${fails.length === 1 ? "issue needs" : "issues need"} immediate action`,
    );
  }
  if (warns.length > 0) {
    parts.push(
      `${warns.length} ${warns.length === 1 ? "item should" : "items should"} be reviewed soon`,
    );
  }

  return `${category.name} scored grade ${category.grade} and ${statusPhrase(status)}. ${parts.join(". ")}.`;
}

function enrichIssue(
  issue: ClientReportIssue,
  context: {
    inventory: WordPressInventory | null;
    platform: string;
    sectionId?: string;
  },
): ClientReportIssue {
  const issueKey = issue.issueKey ?? issue.title;
  const pluginSuggestion = suggestPluginForIssue({
    issueKey,
    sectionId: context.sectionId,
    inventory: context.inventory,
    platform: context.platform,
  });

  return pluginSuggestion ? { ...issue, pluginSuggestion } : issue;
}

function checkToIssue(check: AuditCheck): ClientReportIssue {
  return {
    title: check.label,
    detail: check.detail,
    priority: check.status === "fail" ? "critical" : "important",
    issueKey: check.id,
  };
}

function sectionIssues(
  category: AuditCategory,
  findings: AuditFindingInput[],
  context: {
    inventory: WordPressInventory | null;
    platform: string;
  },
): ClientReportIssue[] {
  return actionableChecksForSection(category, findings)
    .map(checkToIssue)
    .map((issue) =>
      enrichIssue(issue, { ...context, sectionId: category.id }),
    );
}

function friendlyMetricLabel(label: string): string {
  const map: Record<string, string> = {
    "Load time": "How fast the main page loads",
    "Broken links": "Broken links found",
    JavaScript: "Total JavaScript size",
    "Pages scanned": "Pages reviewed in this audit",
    "Issues found": "Total issues found",
    WordPress: "WordPress version",
    PHP: "Server PHP version",
    "Plugin updates": "Plugins needing updates",
    "Inactive plugins": "Unused plugins still installed",
    Theme: "Active theme version",
    "WordPress audit": "WordPress plugin check",
  };
  return map[label] ?? label;
}

function actionableCounts(findings: AuditFindingInput[]) {
  const actionable = filterActionableFindings(findings);
  return {
    critical: actionable.filter((finding) => finding.severity === "blocker")
      .length,
    high: actionable.filter((finding) => finding.severity === "high").length,
  };
}

function buildExecutiveSummary(
  data: ExportData,
  findings: AuditFindingInput[],
): string {
  const pages = data.run.pagesChecked ?? 0;
  const { critical, high } = actionableCounts(findings);
  const { overallGrade, overallLabel, overallScore } = data.report;

  const pagesText =
    pages > 0
      ? `${pages} page${pages === 1 ? "" : "s"}`
      : "the site's key pages";

  let condition = "is in good overall condition";
  if (overallScore < 50) condition = "needs significant improvement";
  else if (overallScore < 75) condition = "is acceptable but has clear room for improvement";
  else if (overallScore < 90) condition = "is generally healthy with a few areas to improve";

  const issuesText =
    critical === 0 && high === 0
      ? "No urgent fixes were identified."
      : `We found ${critical} critical and ${high} high-priority ${critical + high === 1 ? "item" : "items"} that should be addressed soon.`;

  return (
    `This report summarises a health check of ${data.site.name} (${data.site.baseUrl}). ` +
    `We reviewed ${pagesText} on ${formatExportDateShort(data.run.finishedAt ?? data.run.createdAt)}. ` +
    `Overall the site ${condition} (grade ${overallGrade} — ${overallLabel.toLowerCase()}). ${issuesText}`
  );
}

function formatExportDateShort(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function buildOverallHeadline(data: ExportData): string {
  const score = data.report.overallScore;
  if (score >= 90) return "The site is performing well overall.";
  if (score >= 75) return "The site is in reasonable shape with some improvements recommended.";
  if (score >= 50) return "Several issues should be addressed to improve site quality.";
  return "Important issues were found that should be prioritised.";
}

function buildPriorityActions(
  data: ExportData,
  findings: AuditFindingInput[],
): ClientReportIssue[] {
  const fromFindings: ClientReportIssue[] = filterActionableFindings(findings)
    .filter(
      (finding) => finding.severity === "blocker" || finding.severity === "high",
    )
    .map((finding) => ({
      title: finding.title,
      detail: finding.detail ?? undefined,
      priority:
        finding.severity === "blocker" ? "critical" : ("important" as const),
      url: finding.url,
      issueKey: finding.code ?? undefined,
    }));

  const fromChecks: ClientReportIssue[] = data.failedChecks
    .filter(
      (check) =>
        check.status === "fail" &&
        isMaintainerActionableCheck(check, findings),
    )
    .map((check) => ({
      title: check.label,
      detail: check.detail,
      priority: "critical" as const,
      issueKey: check.id,
    }));

  const seen = new Set<string>();
  const merged: ClientReportIssue[] = [];

  for (const issue of [...fromFindings, ...fromChecks]) {
    const key = `${issue.title}:${issue.detail ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(issue);
  }

  return merged
    .slice(0, 12)
    .map((issue) =>
      enrichIssue(issue, {
        inventory: data.wordpressInventory,
        platform: data.site.platform,
      }),
    );
}

const NEXT_STEP_ADVICE: Record<string, (issue: ClientReportIssue) => string> = {
  "JavaScript size": (issue) =>
    `Reduce total JavaScript on the site${issue.detail ? ` (${issue.detail})` : ""}. Review active plugins and theme scripts, remove unused features, and defer scripts that are not needed on every page.`,
  "Image alt text": (issue) =>
    `Add descriptive alt text to images that are missing it${issue.detail ? ` — ${issue.detail}` : ""}.`,
  "WordPress hardening": (issue) => {
    if (issue.detail?.toLowerCase().includes("rest api")) {
      return `Security: ${issue.detail} Restrict public access to user endpoints or install a security plugin that blocks user enumeration.`;
    }
    return issue.detail
      ? `Security: ${issue.detail}`
      : "Review and fix the WordPress security items listed in the Security section.";
  },
  "Broken links on live pages": (issue) =>
    `Fix broken links on live pages${issue.detail ? ` — ${issue.detail}` : ""}.`,
  "Page titles": () =>
    "Add or improve page titles that are missing, duplicated, or still using default placeholder text.",
  "Meta descriptions": () =>
    "Write meta descriptions for pages that are missing them to improve search and social previews.",
  "Primary heading (H1)": (issue) =>
    `Ensure each page has one clear main heading (H1)${issue.detail ? ` — ${issue.detail}` : ""}.`,
  "Social link previews": () =>
    "Add Open Graph images so links shared on social media show a proper preview.",
  "Canonical URLs": () =>
    "Add or fix canonical URLs so search engines know which version of each page to index.",
  "Structured data": () =>
    "Add or fix structured data (schema) so search engines can understand key page content.",
  "404 error page": (issue) =>
    `Improve the site's 404 page${issue.detail ? ` — ${issue.detail}` : ""}.`,
  Favicon: () => "Add a favicon so the site displays correctly in browser tabs and bookmarks.",
  "Sitemap available": () =>
    "Make sure a sitemap is available and linked from robots.txt so search engines can discover pages.",
  "Active plugins": (issue) =>
    `Update outdated plugins${issue.detail ? ` — ${issue.detail}` : ""}.`,
  "Inactive plugins": (issue) =>
    `Remove inactive plugins that are no longer needed${issue.detail ? ` — ${issue.detail}` : ""}.`,
  "WordPress core": (issue) =>
    `Update WordPress core${issue.detail ? ` (${issue.detail})` : ""}.`,
  PHP: (issue) =>
    `Upgrade PHP to a supported version${issue.detail ? ` — ${issue.detail}` : ""}.`,
  "SSL certificate": (issue) =>
    `Renew or fix the SSL certificate${issue.detail ? ` — ${issue.detail}` : ""}.`,
  "Site reachable": () =>
    "Investigate why the site was unreachable or returned errors during the audit.",
};

interface ReportContext {
  inventory: WordPressInventory | null;
  platform: string;
}

function formatNextStep(
  section: ClientReportSection,
  issue: ClientReportIssue,
  context: ReportContext,
): string {
  const advice = NEXT_STEP_ADVICE[issue.title];
  const base = advice
    ? advice(issue)
    : `${section.title} — ${issue.title}${issue.detail ? `: ${issue.detail}` : ""}.`;

  if (issue.pluginSuggestion) {
    return `${base} ${issue.pluginSuggestion}`;
  }

  return appendPluginSuggestion(base, {
    issueKey: issue.issueKey ?? issue.title,
    sectionId: section.id,
    inventory: context.inventory,
    platform: context.platform,
  });
}

function formatPriorityActionStep(
  issue: ClientReportIssue,
  context: ReportContext,
): string {
  const advice = NEXT_STEP_ADVICE[issue.title];
  const base = advice
    ? advice(issue)
    : `${issue.title}${issue.detail ? `: ${issue.detail}` : ""}.`;

  if (issue.pluginSuggestion) {
    return `${base} ${issue.pluginSuggestion}`;
  }

  return appendPluginSuggestion(base, {
    issueKey: issue.issueKey ?? issue.title,
    inventory: context.inventory,
    platform: context.platform,
  });
}

function buildNextSteps(
  sections: ClientReportSection[],
  priorityActions: ClientReportIssue[],
  context: ReportContext,
): string[] {
  const steps: string[] = [];
  const seen = new Set<string>();

  const add = (step: string) => {
    const key = step.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    steps.push(step);
  };

  const sectionRank = { urgent: 0, attention: 1, good: 2 };
  const orderedSections = [...sections].sort(
    (a, b) => sectionRank[a.status] - sectionRank[b.status],
  );

  for (const section of orderedSections) {
    const sortedIssues = [...section.issues].sort((a, b) => {
      if (a.priority === b.priority) return a.title.localeCompare(b.title);
      return a.priority === "critical" ? -1 : 1;
    });

    for (const issue of sortedIssues) {
      add(formatNextStep(section, issue, context));
      if (steps.length >= 8) return steps;
    }
  }

  for (const action of priorityActions) {
    if (steps.some((step) => step.toLowerCase().includes(action.title.toLowerCase()))) {
      continue;
    }
    add(formatPriorityActionStep(action, context));
    if (steps.length >= 8) return steps;
  }

  if (steps.length === 0) {
    return [
      "No urgent actions are required. Continue with routine site maintenance and the next scheduled audit.",
    ];
  }

  return steps;
}

function filterActionableAtAGlance(data: ExportData) {
  return data.report.keyMetrics
    .filter((metric) => metric.label !== "Issues found")
    .map((metric) => ({
      label: friendlyMetricLabel(metric.label),
      value: metric.value,
      note: metric.hint,
    }));
}

export function buildClientReport(data: ExportData): ClientReport {
  const actionableFindings = filterActionableFindings(data.findings);
  const priorityActions = buildPriorityActions(data, actionableFindings);
  const { critical, high } = actionableCounts(actionableFindings);
  const reportContext: ReportContext = {
    inventory: data.wordpressInventory,
    platform: data.site.platform,
  };
  const sections = data.report.categories.map((category) => ({
    id: category.id,
    title: category.name,
    grade: category.grade,
    score: category.score,
    status: sectionStatus(category, actionableFindings),
    summary: buildSectionSummary(category, actionableFindings),
    issues: sectionIssues(category, actionableFindings, reportContext),
  }));

  return {
    executiveSummary: buildExecutiveSummary(data, actionableFindings),
    overallHeadline: buildOverallHeadline(data),
    atAGlance: [
      ...filterActionableAtAGlance(data),
      {
        label: "Actionable issues for your team",
        value: String(critical + high),
        note: `${critical} critical · ${high} high priority`,
      },
    ],
    sections,
    priorityActions,
    nextSteps: buildNextSteps(sections, priorityActions, reportContext),
  };
}

export function priorityLabel(priority: ClientIssuePriority): string {
  return priority === "critical" ? "Critical" : "Important";
}

export function sectionStatusLabel(status: ClientReportSection["status"]): string {
  if (status === "good") return "Good";
  if (status === "attention") return "Needs attention";
  return "Urgent";
}
