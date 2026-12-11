import type { CheckStatus } from "@/lib/audit-report";
import type { WordPressComponent } from "@/lib/wordpress-inventory";

export interface PluginConflict {
  id: string;
  category: string;
  label: string;
  plugins: WordPressComponent[];
  severity: "high" | "medium";
  status: CheckStatus;
  detail: string;
}

interface PluginGroupDefinition {
  id: string;
  label: string;
  severity: "high" | "medium";
  patterns: RegExp[];
  advice: string;
}

const PLUGIN_GROUPS: PluginGroupDefinition[] = [
  {
    id: "security",
    label: "Security / firewall",
    severity: "high",
    patterns: [
      /wordfence/i,
      /sucuri/i,
      /ithemes-security/i,
      /better-wp-security/i,
      /solid-security/i,
      /all-in-one-wp-security/i,
      /bulletproof-security/i,
      /shield-security/i,
      /wp-cerber/i,
      /ninjafirewall/i,
      /security-ninja/i,
      /defender-security/i,
    ],
    advice:
      "Running multiple security plugins causes conflicts, duplicate scans, and slower admin. Keep one primary security plugin.",
  },
  {
    id: "cache",
    label: "Caching",
    severity: "high",
    patterns: [
      /wp-rocket/i,
      /w3-total-cache/i,
      /wp-super-cache/i,
      /litespeed-cache/i,
      /cache-enabler/i,
      /hummingbird/i,
      /swift-performance/i,
      /comet-cache/i,
    ],
    advice:
      "Multiple caching plugins fight over output buffering and rewrite rules. Use one caching solution only.",
  },
  {
    id: "image-optimization",
    label: "Image compression",
    severity: "medium",
    patterns: [
      /wp-smush/i,
      /smush/i,
      /ewww-image-optimizer/i,
      /shortpixel/i,
      /imagify/i,
      /tinify/i,
      /robin-image-optimizer/i,
      /compress-jpeg/i,
      /optimole/i,
    ],
    advice:
      "Multiple image optimizers can re-process the same uploads and slow down the media library. Pick one image compression plugin.",
  },
  {
    id: "seo",
    label: "SEO",
    severity: "medium",
    patterns: [
      /wordpress-seo/i,
      /seo-by-rank-math/i,
      /rank-math/i,
      /all-in-one-seo/i,
      /wp-seopress/i,
      /the-seo-framework/i,
      /seo-pressor/i,
    ],
    advice:
      "Multiple SEO plugins add duplicate meta tags, sitemaps, and schema markup. Use one SEO plugin.",
  },
  {
    id: "backup",
    label: "Backup",
    severity: "medium",
    patterns: [
      /updraftplus/i,
      /backupbuddy/i,
      /duplicator/i,
      /backwpup/i,
      /vaultpress/i,
      /wpvivid/i,
      /blogvault/i,
    ],
    advice:
      "Multiple backup plugins increase storage use and cron load. Standardize on one backup tool.",
  },
  {
    id: "page-builder",
    label: "Page builder",
    severity: "medium",
    patterns: [],
    advice:
      "Multiple page builders bloat the site and make content harder to maintain. Prefer one builder.",
  },
  {
    id: "ssl",
    label: "SSL / HTTPS enforcement",
    severity: "medium",
    patterns: [
      /really-simple-ssl/i,
      /wp-force-ssl/i,
      /ssl-insecure-fix/i,
      /https-redirection/i,
    ],
    advice:
      "Multiple SSL plugins can create redirect loops. Configure HTTPS once at the server or with one plugin.",
  },
  {
    id: "analytics",
    label: "Analytics",
    severity: "medium",
    patterns: [
      /google-analytics-for-wordpress/i,
      /monsterinsights/i,
      /exactmetrics/i,
      /wp-analytify/i,
      /google-site-kit/i,
    ],
    advice:
      "Multiple analytics plugins duplicate tracking scripts and skew reporting. Use one analytics integration.",
  },
  {
    id: "optimization",
    label: "Script / asset optimization",
    severity: "medium",
    patterns: [
      /autoptimize/i,
      /wp-optimize/i,
      /perfmatters/i,
      /asset-cleanup/i,
      /fast-velocity-minify/i,
    ],
    advice:
      "Overlapping optimization plugins can break CSS/JS delivery. Combine needs into one optimizer where possible.",
  },
];

const PAGE_BUILDER_EXCLUDES =
  /essential-addons|elementor-pro|powerpack|unlimited-elements|happy-addons|premium-addons|jet-/i;

/** Plugins that share a vendor name but are not duplicates within a category. */
const GROUP_EXCLUDES: Partial<Record<string, RegExp[]>> = {
  seo: [
    /duplicate-post/i,
    /rewrite-republish/i,
    /yoast-test-helper/i,
    /yoast-acf/i,
  ],
};

const PAGE_BUILDER_FAMILIES: Array<{ id: string; patterns: RegExp[] }> = [
  { id: "elementor", patterns: [/^elementor\/elementor\.php$/i, /^elementor$/i] },
  { id: "beaver-builder", patterns: [/beaver-builder/i, /bb-plugin/i] },
  { id: "divi", patterns: [/divi-builder/i, /^divi\//i] },
  { id: "visual-composer", patterns: [/visual-composer|js_composer/i] },
  { id: "siteorigin", patterns: [/siteorigin-panels/i] },
  { id: "thrive", patterns: [/thrive-visual-editor/i] },
  { id: "bricks", patterns: [/bricks/i] },
  { id: "oxygen", patterns: [/oxygen/i] },
];

function pluginHaystack(plugin: WordPressComponent): string {
  return `${plugin.slug ?? ""} ${plugin.name}`.toLowerCase();
}

function pageBuilderFamily(plugin: WordPressComponent): string | null {
  const slug = (plugin.slug ?? "").toLowerCase();
  const haystack = pluginHaystack(plugin);
  if (PAGE_BUILDER_EXCLUDES.test(haystack)) return null;

  if (slug === "elementor") return "elementor";

  for (const family of PAGE_BUILDER_FAMILIES) {
    if (family.id === "elementor") continue;
    if (family.patterns.some((pattern) => pattern.test(haystack) || pattern.test(slug))) {
      return family.id;
    }
  }

  return null;
}

function matchesGroup(plugin: WordPressComponent, group: PluginGroupDefinition): boolean {
  const haystack = pluginHaystack(plugin);
  const excludes = GROUP_EXCLUDES[group.id];
  if (excludes?.some((pattern) => pattern.test(haystack))) {
    return false;
  }
  return group.patterns.some((pattern) => pattern.test(haystack));
}

export function detectPluginConflicts(
  plugins: WordPressComponent[],
): PluginConflict[] {
  const activePlugins = plugins.filter((plugin) => plugin.active);
  const conflicts: PluginConflict[] = [];

  for (const group of PLUGIN_GROUPS) {
    if (group.id === "page-builder") {
      const families = new Map<string, WordPressComponent[]>();
      for (const plugin of activePlugins) {
        const family = pageBuilderFamily(plugin);
        if (!family) continue;
        const current = families.get(family) ?? [];
        current.push(plugin);
        families.set(family, current);
      }

      const distinctFamilies = [...families.entries()].filter(
        ([, matched]) => matched.length > 0,
      );
      if (distinctFamilies.length < 2) continue;

      const matched = distinctFamilies.flatMap(([, items]) => items);
      const names = matched.map((plugin) => plugin.name).join(", ");
      conflicts.push({
        id: group.id,
        category: group.id,
        label: `Duplicate ${group.label.toLowerCase()} plugins`,
        plugins: matched,
        severity: group.severity,
        status: group.severity === "high" ? "fail" : "warn",
        detail: `${names} are all active. ${group.advice}`,
      });
      continue;
    }

    const matched = activePlugins.filter((plugin) => matchesGroup(plugin, group));
    if (matched.length < 2) continue;

    const names = matched.map((plugin) => plugin.name).join(", ");
    conflicts.push({
      id: group.id,
      category: group.id,
      label: `Duplicate ${group.label.toLowerCase()} plugins`,
      plugins: matched,
      severity: group.severity,
      status: group.severity === "high" ? "fail" : "warn",
      detail: `${names} are all active. ${group.advice}`,
    });
  }

  return conflicts.sort((a, b) => {
    if (a.severity === b.severity) return a.label.localeCompare(b.label);
    return a.severity === "high" ? -1 : 1;
  });
}

export function pluginConflictFindings(
  conflicts: PluginConflict[],
  baseUrl: string,
): Array<{
  severity: "high" | "medium";
  code: string;
  title: string;
  detail: string;
  url: string;
}> {
  return conflicts.map((conflict) => ({
    severity: conflict.severity === "high" ? "high" : "medium",
    code: `wp-plugin-duplicate-${conflict.id}`,
    title: conflict.label,
    detail: conflict.detail,
    url: baseUrl,
  }));
}
