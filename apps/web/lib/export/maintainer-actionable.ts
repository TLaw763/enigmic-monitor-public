import type { AuditCheck, AuditFindingInput } from "@/lib/audit-report";

/**
 * Finding codes that are technical, diagnostic, or outside typical
 * maintainer control — omitted from client-facing PDF/DOCX reports.
 */
const NON_ACTIONABLE_FINDING_CODES = new Set([
  "sourcemap-exposed",
  "hydration-mismatch",
  "console-errors",
  "browser-load-failed",
  "requests-failed",
  "csr-only-content",
  "empty-source",
  "wp-fingerprint-missing",
  "wf-fingerprint-missing",
  "lh-perf-poor",
  "lh-perf-needs-work",
  "lh-a11y-poor",
  "lh-a11y-needs-work",
  "lh-seo-poor",
  "lh-seo-needs-work",
  "lh-best-practices",
  "cwv-lcp-poor",
  "cwv-lcp-needs-work",
  "cwv-cls-poor",
  "cwv-cls-needs-work",
  "cwv-inp-poor",
  "cwv-inp-needs-work",
]);

/**
 * Report checks driven by the codes above or that restate automated scores
 * without a clear maintainer fix in the report context.
 */
const NON_ACTIONABLE_CHECK_IDS = new Set([
  "source-maps",
  "browser-errors",
  "performance-score",
  "seo-score",
  "accessibility-score",
  "security-practices",
  "load-speed",
  "layout-stability",
  "interactivity",
]);

function combinedText(finding: AuditFindingInput): string {
  return `${finding.url ?? ""} ${finding.detail ?? ""}`.toLowerCase();
}

/** Vendor, core, or CDN assets — maintainers cannot fix the bundle itself. */
export function isThirdPartyAssetPath(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes("/wp-content/plugins/") ||
    lower.includes("/wp-includes/") ||
    lower.includes("/node_modules/") ||
    lower.includes("googletagmanager.com") ||
    lower.includes("google-analytics.com") ||
    lower.includes("googleapis.com") ||
    lower.includes("gstatic.com") ||
    lower.includes("cloudflare.com") ||
    lower.includes("jquery.com") ||
    lower.includes("jsdelivr.net") ||
    lower.includes("unpkg.com")
  );
}

export function isMaintainerActionableFinding(
  finding: AuditFindingInput,
): boolean {
  if (!finding.code) return true;

  if (NON_ACTIONABLE_FINDING_CODES.has(finding.code)) {
    return false;
  }

  if (
    finding.code === "js-oversized-actual" &&
    isThirdPartyAssetPath(combinedText(finding))
  ) {
    return false;
  }

  return true;
}

export function isMaintainerActionableCheck(
  check: AuditCheck,
  findings: AuditFindingInput[],
): boolean {
  if (NON_ACTIONABLE_CHECK_IDS.has(check.id)) {
    return false;
  }

  if (check.id === "javascript-size") {
    return true;
  }

  const relatedFindings = findings.filter((finding) => {
    if (!finding.code) return false;
    if (check.id === "wp-hardening") {
      return ["wp-readme-exposed", "wp-user-enum", "wp-xmlrpc-enabled"].includes(
        finding.code,
      );
    }
    return check.detail?.includes(finding.title);
  });

  if (relatedFindings.length === 0) {
    return true;
  }

  return relatedFindings.some(isMaintainerActionableFinding);
}

export function filterActionableFindings(
  findings: AuditFindingInput[],
): AuditFindingInput[] {
  return findings.filter(isMaintainerActionableFinding);
}

export function filterActionableChecks(
  checks: AuditCheck[],
  findings: AuditFindingInput[],
): AuditCheck[] {
  return checks.filter((check) => isMaintainerActionableCheck(check, findings));
}
