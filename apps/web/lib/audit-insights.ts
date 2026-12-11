import type { LighthouseResult } from "@/lib/types";

export interface GeneratedFinding {
  code: string;
  severity: "blocker" | "high" | "medium";
  title: string;
  detail: string;
  url: string;
}

export function normalizeAuditUrl(baseUrl: string): string {
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol === "http:") {
      parsed.protocol = "https:";
    }
    const normalized = parsed.toString().replace(/\/$/, "");
    return normalized || parsed.origin;
  } catch {
    return baseUrl.replace(/\/$/, "");
  }
}

export function findingsFromLighthouse(
  results: LighthouseResult[],
): GeneratedFinding[] {
  const findings: GeneratedFinding[] = [];

  for (const result of results) {
    const path = result.url.replace(/^https?:\/\//, "");

    // Align with typical PageSpeed bands: 90+ great, 70–89 OK, 50–69 needs work, <50 poor.
    if (result.perfScore < 50) {
      findings.push({
        code: "lh-perf-poor",
        severity: "high",
        title: `Poor performance score (${result.perfScore})`,
        detail: "Lighthouse performance is below 50. Review LCP, CLS, and main-thread work.",
        url: result.url,
      });
    } else if (result.perfScore < 70) {
      findings.push({
        code: "lh-perf-needs-work",
        severity: "medium",
        title: `Performance needs improvement (${result.perfScore})`,
        detail: "Lighthouse performance is below 70. There is room to optimize loading and interactivity.",
        url: result.url,
      });
    }

    if (result.a11yScore < 50) {
      findings.push({
        code: "lh-a11y-poor",
        severity: "high",
        title: `Poor accessibility score (${result.a11yScore})`,
        detail: "Lighthouse accessibility is below 50. Review contrast, labels, and keyboard navigation.",
        url: result.url,
      });
    } else if (result.a11yScore < 90) {
      findings.push({
        code: "lh-a11y-needs-work",
        severity: "medium",
        title: `Accessibility needs improvement (${result.a11yScore})`,
        detail: "Lighthouse accessibility is below 90.",
        url: result.url,
      });
    }

    if (result.seoScore < 50) {
      findings.push({
        code: "lh-seo-poor",
        severity: "high",
        title: `Poor SEO score (${result.seoScore})`,
        detail: "Lighthouse SEO is below 50. Review metadata, crawlability, and mobile usability.",
        url: result.url,
      });
    } else if (result.seoScore < 90) {
      findings.push({
        code: "lh-seo-needs-work",
        severity: "medium",
        title: `SEO needs improvement (${result.seoScore})`,
        detail: "Lighthouse SEO is below 90.",
        url: result.url,
      });
    }

    if (result.bestPracticesScore < 90) {
      findings.push({
        code: "lh-best-practices",
        severity: "medium",
        title: `Best practices score (${result.bestPracticesScore})`,
        detail: "Review HTTPS usage, security headers, and deprecated APIs.",
        url: result.url,
      });
    }

    if (result.lcpMs > 4000) {
      findings.push({
        code: "cwv-lcp-poor",
        severity: "high",
        title: `Slow LCP (${Math.round(result.lcpMs)}ms)`,
        detail: "Largest Contentful Paint exceeds 4s. Optimize hero images, fonts, and server response.",
        url: result.url,
      });
    } else if (result.lcpMs > 2500) {
      findings.push({
        code: "cwv-lcp-needs-work",
        severity: "medium",
        title: `LCP needs improvement (${Math.round(result.lcpMs)}ms)`,
        detail: "Largest Contentful Paint exceeds 2.5s.",
        url: result.url,
      });
    }

    if (result.cls > 0.25) {
      findings.push({
        code: "cwv-cls-poor",
        severity: "high",
        title: `High layout shift (CLS ${result.cls.toFixed(3)})`,
        detail: "Cumulative Layout Shift exceeds 0.25. Reserve space for ads, images, and embeds.",
        url: result.url,
      });
    } else if (result.cls > 0.1) {
      findings.push({
        code: "cwv-cls-needs-work",
        severity: "medium",
        title: `Layout shift needs improvement (CLS ${result.cls.toFixed(3)})`,
        detail: "Cumulative Layout Shift exceeds 0.1.",
        url: result.url,
      });
    }

    if (result.inpMs > 500) {
      findings.push({
        code: "cwv-inp-poor",
        severity: "high",
        title: `Slow interaction response (${Math.round(result.inpMs)}ms)`,
        detail: "Interaction to Next Paint exceeds 500ms.",
        url: result.url,
      });
    } else if (result.inpMs > 200) {
      findings.push({
        code: "cwv-inp-needs-work",
        severity: "medium",
        title: `Interaction response needs work (${Math.round(result.inpMs)}ms)`,
        detail: "Interaction to Next Paint exceeds 200ms.",
        url: result.url,
      });
    }

    if (findings.filter((f) => f.url === result.url).length === 0 && path) {
      // No issues for this page from lighthouse — skip silent pass
    }
  }

  return findings;
}

export function countSeverities(findings: Array<{ severity: string }>) {
  return {
    blocker: findings.filter((f) => f.severity === "blocker").length,
    high: findings.filter((f) => f.severity === "high").length,
    medium: findings.filter((f) => f.severity === "medium").length,
  };
}

/** Headline score: average of graded category scores (matches the A–F chips in the report). */
export function overallScoreFromCategories(categoryScores: number[]): number {
  if (categoryScores.length === 0) return 100;
  return Math.round(
    categoryScores.reduce((sum, score) => sum + score, 0) / categoryScores.length,
  );
}

export function resolveOverallScore(options: {
  meta?: Record<string, unknown> | null;
  categoryScores?: number[];
  blockerCount?: number;
  highCount?: number;
  mediumCount?: number;
  pageResults?: Array<{
    perfScore: number | null;
    a11yScore: number | null;
    seoScore: number | null;
  }>;
}): number {
  if (typeof options.meta?.overallScore === "number") {
    return options.meta.overallScore;
  }
  if (options.categoryScores && options.categoryScores.length > 0) {
    return overallScoreFromCategories(options.categoryScores);
  }
  return computeHealthScore(
    options.blockerCount ?? 0,
    options.highCount ?? 0,
    options.mediumCount ?? 0,
    options.pageResults ?? [],
  );
}

export function computeHealthScore(
  blockerCount: number,
  highCount: number,
  mediumCount: number,
  pageResults: Array<{ perfScore: number | null; a11yScore: number | null; seoScore: number | null }>,
): number {
  let score = 100;
  score -= blockerCount * 25;
  score -= highCount * 10;
  score -= mediumCount * 3;

  if (pageResults.length > 0) {
    const avgPerf =
      pageResults.reduce((sum, r) => sum + (r.perfScore ?? 0), 0) /
      pageResults.length;
    const avgA11y =
      pageResults.reduce((sum, r) => sum + (r.a11yScore ?? 0), 0) /
      pageResults.length;
    const avgSeo =
      pageResults.reduce((sum, r) => sum + (r.seoScore ?? 0), 0) /
      pageResults.length;
    const perfBlend = (avgPerf + avgA11y + avgSeo) / 3;
    score = Math.round(score * 0.6 + perfBlend * 0.4);
  }

  return Math.max(0, Math.min(100, score));
}

export function healthLabel(score: number): string {
  if (score >= 90) return "Excellent";
  if (score >= 75) return "Good";
  if (score >= 50) return "Needs attention";
  return "Critical";
}

export function readAuditNotes(
  meta: Record<string, unknown> | null | undefined,
): string[] {
  if (!meta || !Array.isArray(meta.notes)) return [];
  return meta.notes.filter((note): note is string => typeof note === "string");
}

export function buildRecommendations(input: {
  meta: Record<string, unknown> | null | undefined;
  pagesChecked: number | null;
  pageResultsCount: number;
  browserMode: boolean;
  findingsCount: number;
  platform?: string;
  sitemapUrl?: string | null;
  wordpressPluginConfigured?: boolean;
}): string[] {
  const tips: string[] = [];
  const notes = readAuditNotes(input.meta);

  if (input.pagesChecked != null && input.pagesChecked <= 1) {
    tips.push(
      input.sitemapUrl
        ? "Only one page was discovered. Verify the sitemap URL returns multiple page URLs."
        : "Only one page was discovered. Add a sitemap URL in site settings or ensure /sitemap.xml is reachable.",
    );
  }

  if (!input.browserMode) {
    tips.push(
      "Enable browser checks in site settings to catch console errors and measure true transfer sizes.",
    );
  } else if (input.meta && Array.isArray(input.meta.browser_pages_checked)) {
    const pages = input.meta.browser_pages_checked.filter(
      (page): page is string => typeof page === "string",
    );
    if (pages.length > 0) {
      tips.push(
        `Browser console checks ran on ${pages.length} page(s): ${pages
          .map((page) => page.replace(/^https?:\/\//, ""))
          .join(", ")}. Errors may not appear on pages you test manually if they were not in this set.`,
      );
    }
  }

  if (input.platform === "wordpress" && !input.sitemapUrl) {
    tips.push(
      "Add a sitemap URL in site settings (e.g. /sitemap_index.xml) so the crawl discovers more than the homepage.",
    );
  }

  if (
    input.platform === "wordpress" &&
    input.wordpressPluginConfigured === false
  ) {
    tips.push(
      "Install Enigmic Audit Helper on WordPress and add the API key in site settings for internal plugin, theme, and update checks.",
    );
  }

  if (input.platform === "wordpress") {
    tips.push(
      "WordPress audits check readme.html, XML-RPC, REST user enumeration, debug.log, and sitemap plugins.",
    );
  }

  if (input.platform === "webflow") {
    tips.push(
      "Webflow audits check for staging subdomain links, the Made in Webflow badge, and publish hygiene.",
    );
  }

  if (input.pageResultsCount === 0) {
    tips.push(
      "Performance metrics were not collected. Restart the worker and run a fresh audit.",
    );
  }

  if (input.findingsCount === 0 && input.pageResultsCount > 0) {
    tips.push(
      "No code audit issues were found. Review the graded checks above for any warnings.",
    );
  }

  for (const note of notes) {
    if (!tips.includes(note)) tips.push(note);
  }

  return tips;
}
