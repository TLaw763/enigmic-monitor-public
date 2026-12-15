import { normalizeAuditUrl } from "@/lib/audit-insights";

const LIGHTHOUSE_STATIC_PATH =
  /\.(js|mjs|cjs|css|map|jpg|jpeg|png|gif|webp|svg|ico|woff2?|ttf|eot|pdf|zip|xml|json|txt)(\?|$)/i;

/** Endpoints that answer with JSON, XML or a login form, never a page. */
const LIGHTHOUSE_NON_PAGE_PATH =
  /^\/(wp-json|wp-admin|api|graphql)(\/|$)|\/xmlrpc\.php$|\/wp-login\.php$|\/(feed|rss)\/?$/;

function siteHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

/**
 * Lighthouse only audits HTML pages on the site itself: not assets, API
 * endpoints, internal probe URLs or third-party URLs a finding points at
 * (e.g. an exposed gtag source map).
 */
export function isLighthouseCandidate(url: string, baseUrl: string): boolean {
  try {
    const parsed = new URL(url);
    if (siteHost(parsed.hostname) !== siteHost(new URL(baseUrl).hostname))
      return false;
    if (parsed.searchParams.has("rest_route")) return false;
    const path = parsed.pathname.toLowerCase();
    if (path.includes("site-check-404-probe")) return false;
    if (LIGHTHOUSE_STATIC_PATH.test(path)) return false;
    if (LIGHTHOUSE_NON_PAGE_PATH.test(path)) return false;
    if (path.includes("/wp-content/uploads/")) return false;
    if (path.endsWith("/robots.txt") || path.endsWith("/llms.txt"))
      return false;
    return true;
  } catch {
    return false;
  }
}

export function selectLighthouseUrls(
  site: { baseUrl: string; lighthousePages: number },
  findingUrls: string[],
): string[] {
  const base = normalizeAuditUrl(site.baseUrl);
  const unique = new Set<string>([base]);
  for (const url of findingUrls) {
    if (!url || unique.size >= site.lighthousePages) continue;
    const normalized = normalizeAuditUrl(url);
    if (isLighthouseCandidate(normalized, base)) {
      unique.add(normalized);
    }
  }
  return Array.from(unique).slice(0, site.lighthousePages);
}
