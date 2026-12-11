import type { WordPressComponent, WordPressInventory } from "@/lib/wordpress-inventory";

export type PluginSuggestionCategory =
  | "security"
  | "cache"
  | "seo"
  | "broken-links"
  | "ssl";

export interface PluginCatalogEntry {
  id: string;
  name: string;
  patterns: RegExp[];
  category: PluginSuggestionCategory;
  /** Plain-language benefit for client reports. */
  blurb: string;
}

export const PLUGIN_CATALOG: PluginCatalogEntry[] = [
  {
    id: "wordfence",
    name: "Wordfence Security",
    patterns: [/wordfence/i],
    category: "security",
    blurb:
      "adds a firewall, blocks user enumeration, and hardens common WordPress entry points",
  },
  {
    id: "solid-security",
    name: "Solid Security",
    patterns: [/ithemes-security/i, /better-wp-security/i, /solid-security/i],
    category: "security",
    blurb:
      "restricts REST API user discovery, strengthens login security, and hides common WordPress files",
  },
  {
    id: "sucuri",
    name: "Sucuri Security",
    patterns: [/sucuri/i],
    category: "security",
    blurb: "adds malware scanning, hardening options, and security monitoring",
  },
  {
    id: "all-in-one-wp-security",
    name: "All-In-One Security",
    patterns: [/all-in-one-wp-security/i],
    category: "security",
    blurb: "blocks user enumeration and applies WordPress hardening presets",
  },
  {
    id: "wp-rocket",
    name: "WP Rocket",
    patterns: [/wp-rocket/i],
    category: "cache",
    blurb: "caches pages and minifies JavaScript and CSS to reduce load times",
  },
  {
    id: "litespeed-cache",
    name: "LiteSpeed Cache",
    patterns: [/litespeed-cache/i],
    category: "cache",
    blurb: "combines caching with JavaScript and CSS minification",
  },
  {
    id: "autoptimize",
    name: "Autoptimize",
    patterns: [/autoptimize/i],
    category: "cache",
    blurb: "aggregates and minifies scripts and styles to reduce page weight",
  },
  {
    id: "w3-total-cache",
    name: "W3 Total Cache",
    patterns: [/w3-total-cache/i],
    category: "cache",
    blurb: "caches pages and can minify theme and plugin assets",
  },
  {
    id: "yoast-seo",
    name: "Yoast SEO",
    patterns: [/wordpress-seo/i],
    category: "seo",
    blurb: "manages titles, meta descriptions, sitemaps, and structured data",
  },
  {
    id: "rank-math",
    name: "Rank Math SEO",
    patterns: [/seo-by-rank-math/i, /rank-math/i],
    category: "seo",
    blurb: "handles SEO metadata, schema markup, and XML sitemaps",
  },
  {
    id: "seopress",
    name: "SEOPress",
    patterns: [/wp-seopress/i],
    category: "seo",
    blurb: "manages on-page SEO, social previews, and sitemaps",
  },
  {
    id: "broken-link-checker",
    name: "Broken Link Checker",
    patterns: [/broken-link-checker/i],
    category: "broken-links",
    blurb: "finds and helps fix broken links across the site",
  },
  {
    id: "really-simple-ssl",
    name: "Really Simple SSL",
    patterns: [/really-simple-ssl/i],
    category: "ssl",
    blurb: "helps enforce HTTPS across the site and fix mixed-content issues",
  },
];

/** Maps audit check IDs, check labels, or finding codes to catalog entry IDs (priority order). */
const ISSUE_PLUGIN_MAP: Record<string, string[]> = {
  "wp-hardening": ["wordfence", "solid-security", "all-in-one-wp-security", "sucuri"],
  "WordPress hardening": ["wordfence", "solid-security", "all-in-one-wp-security", "sucuri"],
  "wp-user-enum": ["wordfence", "solid-security", "all-in-one-wp-security", "sucuri"],
  "wp-readme-exposed": ["wordfence", "solid-security", "all-in-one-wp-security"],
  "wp-xmlrpc-enabled": ["wordfence", "solid-security", "all-in-one-wp-security"],
  "wp-debug-log-exposed": ["wordfence", "solid-security", "sucuri"],
  "javascript-size": ["wp-rocket", "litespeed-cache", "autoptimize", "w3-total-cache"],
  "JavaScript size": ["wp-rocket", "litespeed-cache", "autoptimize", "w3-total-cache"],
  "js-oversized": ["wp-rocket", "litespeed-cache", "autoptimize", "w3-total-cache"],
  "js-oversized-actual": ["wp-rocket", "litespeed-cache", "autoptimize", "w3-total-cache"],
  titles: ["yoast-seo", "rank-math", "seopress"],
  "Page titles": ["yoast-seo", "rank-math", "seopress"],
  "title-missing": ["yoast-seo", "rank-math", "seopress"],
  "title-default": ["yoast-seo", "rank-math", "seopress"],
  "title-duplicate": ["yoast-seo", "rank-math", "seopress"],
  descriptions: ["yoast-seo", "rank-math", "seopress"],
  "Meta descriptions": ["yoast-seo", "rank-math", "seopress"],
  "description-missing": ["yoast-seo", "rank-math", "seopress"],
  "social-preview": ["yoast-seo", "rank-math", "seopress"],
  "Social link previews": ["yoast-seo", "rank-math", "seopress"],
  "og-image-missing": ["yoast-seo", "rank-math", "seopress"],
  "structured-data": ["yoast-seo", "rank-math", "seopress"],
  "Structured data": ["yoast-seo", "rank-math", "seopress"],
  "structured-data-missing": ["yoast-seo", "rank-math", "seopress"],
  canonical: ["yoast-seo", "rank-math", "seopress"],
  "Canonical URLs": ["yoast-seo", "rank-math", "seopress"],
  sitemap: ["yoast-seo", "rank-math", "seopress"],
  "Sitemap available": ["yoast-seo", "rank-math", "seopress"],
  "sitemap-missing": ["yoast-seo", "rank-math", "seopress"],
  "wp-sitemap-missing": ["yoast-seo", "rank-math", "seopress"],
  "broken-links": ["broken-link-checker"],
  "Broken links on live pages": ["broken-link-checker"],
  "link-broken": ["broken-link-checker"],
  ssl: ["really-simple-ssl"],
  "SSL certificate": ["really-simple-ssl"],
  "ssl-expiring": ["really-simple-ssl"],
};

const SECTION_CATEGORY_MAP: Record<string, PluginSuggestionCategory> = {
  security: "security",
  performance: "cache",
  seo: "seo",
};

const catalogById = new Map(PLUGIN_CATALOG.map((entry) => [entry.id, entry]));

function pluginHaystack(plugin: WordPressComponent): string {
  return `${plugin.slug ?? ""} ${plugin.name}`.toLowerCase();
}

function isEntryInstalled(
  plugins: WordPressComponent[],
  entry: PluginCatalogEntry,
): boolean {
  return plugins.some((plugin) =>
    entry.patterns.some((pattern) => pattern.test(pluginHaystack(plugin))),
  );
}

function activePlugins(inventory: WordPressInventory): WordPressComponent[] {
  return inventory.plugins.filter((plugin) => plugin.active);
}

function categoryIsCovered(
  inventory: WordPressInventory,
  category: PluginSuggestionCategory,
): boolean {
  const active = activePlugins(inventory);
  return PLUGIN_CATALOG.some(
    (entry) => entry.category === category && isEntryInstalled(active, entry),
  );
}

function resolveCatalogIds(issueKey: string, sectionId?: string): string[] {
  const mapped = ISSUE_PLUGIN_MAP[issueKey];
  if (mapped?.length) return mapped;

  if (sectionId) {
    const category = SECTION_CATEGORY_MAP[sectionId];
    if (category) {
      return PLUGIN_CATALOG.filter((entry) => entry.category === category).map(
        (entry) => entry.id,
      );
    }
  }

  return [];
}

export function suggestPluginForIssue(input: {
  issueKey: string;
  sectionId?: string;
  inventory: WordPressInventory | null;
  platform: string;
}): string | null {
  if (input.platform !== "wordpress" || !input.inventory?.pluginAuditAvailable) {
    return null;
  }

  const catalogIds = resolveCatalogIds(input.issueKey, input.sectionId);
  if (catalogIds.length === 0) return null;

  const firstEntry = catalogById.get(catalogIds[0]);
  if (firstEntry && categoryIsCovered(input.inventory, firstEntry.category)) {
    return null;
  }

  const active = activePlugins(input.inventory);
  for (const id of catalogIds) {
    const entry = catalogById.get(id);
    if (!entry || isEntryInstalled(active, entry)) continue;

    return `Consider installing ${entry.name} — ${entry.blurb}.`;
  }

  return null;
}

export function appendPluginSuggestion(
  baseText: string,
  input: {
    issueKey: string;
    sectionId?: string;
    inventory: WordPressInventory | null;
    platform: string;
  },
): string {
  const suggestion = suggestPluginForIssue(input);
  if (!suggestion) return baseText;
  return `${baseText} ${suggestion}`;
}
