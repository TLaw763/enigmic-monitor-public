import type { CheckStatus } from "@/lib/audit-report";
import {
  compareUpdateSeverity,
  updateSeverityLabel,
  type UpdateSeverity,
} from "@/lib/wordpress-version";

export interface WordPressComponent {
  name: string;
  slug?: string;
  version: string;
  latestVersion?: string;
  updateAvailable: boolean;
  updateSeverity: UpdateSeverity;
  active: boolean;
  type: "core" | "php" | "plugin" | "theme";
  status: CheckStatus;
  detail: string;
}

export interface WordPressInventory {
  core: WordPressComponent | null;
  php: WordPressComponent | null;
  activeTheme: WordPressComponent | null;
  plugins: WordPressComponent[];
  themes: WordPressComponent[];
  pluginAuditAvailable: boolean;
  source: "audit" | "health" | "meta";
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readBool(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function comparePhpStatus(version: string): CheckStatus {
  const match = version.match(/^(\d+)\.(\d+)/);
  if (!match) return "na";
  const major = Number(match[1]);
  const minor = Number(match[2]);

  if (major < 8) return "fail";
  if (major === 8 && minor < 2) return "warn";
  return "pass";
}

function phpDetail(version: string, status: CheckStatus): string {
  if (status === "pass") return "PHP version is current and supported";
  if (status === "warn") {
    return "PHP 8.1 is nearing end of support — plan an upgrade to 8.2+";
  }
  if (status === "fail") {
    return "PHP version is outdated or unsupported — upgrade urgently";
  }
  return `Running PHP ${version}`;
}

function statusFromUpdateSeverity(severity: UpdateSeverity): CheckStatus {
  if (severity === "major") return "fail";
  if (severity === "minor" || severity === "patch") return "warn";
  if (severity === "unknown") return "warn";
  return "pass";
}

function resolveComponentStatus(
  type: WordPressComponent["type"],
  active: boolean,
  updateAvailable: boolean,
  updateSeverity: UpdateSeverity,
  version: string,
  latestVersion: string | undefined,
): { status: CheckStatus; detail: string } {
  if (type === "plugin" && !active) {
    if (updateAvailable && latestVersion) {
      return {
        status: "warn",
        detail: `Inactive — not loaded on the site (${updateSeverityLabel(updateSeverity)}: ${version} → ${latestVersion}). Remove if unused.`,
      };
    }
    return {
      status: "warn",
      detail: "Inactive — not loaded on the site. Remove if you no longer need it.",
    };
  }

  if (type === "php") {
    const status = updateAvailable ? "fail" : comparePhpStatus(version);
    return { status, detail: phpDetail(version, status) };
  }

  if (!updateAvailable) {
    return {
      status: "pass",
      detail: type === "core" ? "WordPress core is up to date" : "Up to date",
    };
  }

  const status = statusFromUpdateSeverity(updateSeverity);
  const label = updateSeverityLabel(updateSeverity);
  const versionText = latestVersion
    ? `${version} → ${latestVersion}`
    : version;

  if (type === "core") {
    return {
      status,
      detail: `${label}: ${versionText}`,
    };
  }

  return {
    status,
    detail: `${label}: ${versionText}`,
  };
}

function parseVersionInfo(
  raw: Record<string, unknown>,
  type: WordPressComponent["type"],
  fallbackName: string,
): WordPressComponent | null {
  const version =
    readString(raw.version) ??
    readString(raw.current_version) ??
    readString(raw.currentVersion);
  if (!version) return null;

  const latestVersion =
    readString(raw.latest_version) ??
    readString(raw.latestVersion) ??
    readString(raw.update_version) ??
    readString(raw.updateVersion) ??
    readString(raw.new_version) ??
    readString(raw.newVersion);

  const updateAvailable =
    readBool(raw.update_available) ??
    readBool(raw.updateAvailable) ??
    readBool(raw.needs_update) ??
    readBool(raw.needsUpdate) ??
    (latestVersion ? latestVersion !== version : false);

  const active = type === "plugin" ? readBool(raw.active) !== false : true;

  const updateSeverity =
    updateAvailable && latestVersion
      ? compareUpdateSeverity(version, latestVersion)
      : updateAvailable
        ? "unknown"
        : "none";

  const name =
    readString(raw.name) ??
    readString(raw.title) ??
    readString(raw.label) ??
    fallbackName;

  const { status, detail } = resolveComponentStatus(
    type,
    active,
    updateAvailable,
    updateSeverity,
    version,
    latestVersion,
  );

  return {
    name,
    slug:
      readString(raw.slug) ??
      readString(raw.id) ??
      (readString(raw.file)?.split("/")[0] ?? undefined),
    version,
    latestVersion,
    updateAvailable,
    updateSeverity,
    active,
    type,
    status,
    detail,
  };
}

function parseComponentList(
  value: unknown,
  type: "plugin" | "theme",
): WordPressComponent[] {
  if (!Array.isArray(value)) return [];

  return value
    .filter((item): item is Record<string, unknown> =>
      typeof item === "object" && item != null,
    )
    .map((item) =>
      parseVersionInfo(
        item,
        type,
        type === "plugin" ? "Plugin" : "Theme",
      ),
    )
    .filter((item): item is WordPressComponent => item != null);
}

function pickRecord(...candidates: unknown[]): Record<string, unknown> | null {
  for (const candidate of candidates) {
    if (typeof candidate === "object" && candidate != null && !Array.isArray(candidate)) {
      return candidate as Record<string, unknown>;
    }
  }
  return null;
}

function extractInventoryRoot(meta: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!meta) return null;

  const pluginMeta = pickRecord(meta.wordpress_inventory, meta.wordpress_plugin_meta);
  if (pluginMeta) return pluginMeta;

  return meta;
}

export function parseWordPressInventory(
  meta: Record<string, unknown> | null | undefined,
  health?: Record<string, unknown> | null,
): WordPressInventory | null {
  const root = extractInventoryRoot(meta ?? null);
  const healthRecord = health ?? pickRecord(meta?.wordpress_plugin_health);

  const coreRaw =
    pickRecord(
      root?.core,
      root?.wordpress,
      root?.wordpress_core,
      root?.wp_core,
    ) ??
    (root
      ? {
          version:
            root.wordpress_version ??
            root.wordpressVersion ??
            root.wp_version ??
            root.wpVersion,
          latest_version:
            root.wordpress_latest ??
            root.wordpressLatest ??
            root.latest_wordpress_version,
          update_available:
            root.wordpress_update_available ??
            root.wordpressUpdateAvailable ??
            root.core_update_available,
        }
      : null);

  const phpRaw =
    pickRecord(root?.php, root?.php_runtime, root?.runtime) ??
    (root
      ? {
          version: root.php_version ?? root.phpVersion,
          latest_version: root.php_latest ?? root.phpLatest,
          update_available: root.php_update_available ?? root.phpUpdateAvailable,
          recommended: root.php_recommended ?? root.phpRecommended,
        }
      : null);

  const themeRaw =
    pickRecord(root?.active_theme, root?.activeTheme, root?.theme) ??
    parseComponentList(root?.themes, "theme").find((theme) => theme.active) ??
    null;

  const plugins = parseComponentList(
    root?.plugins ?? root?.installed_plugins ?? root?.installedPlugins,
    "plugin",
  );

  const themes = parseComponentList(
    root?.themes ?? root?.installed_themes ?? root?.installedThemes,
    "theme",
  );

  const core =
    coreRaw && typeof coreRaw === "object"
      ? parseVersionInfo(coreRaw as Record<string, unknown>, "core", "WordPress")
      : null;

  const php =
    phpRaw && typeof phpRaw === "object"
      ? parseVersionInfo(phpRaw as Record<string, unknown>, "php", "PHP")
      : null;

  const activeTheme =
    themeRaw && typeof themeRaw === "object" && "version" in themeRaw
      ? parseVersionInfo(themeRaw as Record<string, unknown>, "theme", "Active theme")
      : themes.find((theme) => theme.active) ?? themes[0] ?? null;

  if (!core && !php && plugins.length === 0 && !activeTheme) {
    const pluginConnected =
      healthRecord?.ok === true ||
      healthRecord?.installed === true ||
      readString(healthRecord?.message)?.includes("installed");

    if (!pluginConnected) return null;

    return {
      core: null,
      php: null,
      activeTheme: null,
      plugins: [],
      themes: [],
      pluginAuditAvailable: false,
      source: "health",
    };
  }

  const hasInventoryData =
    core != null || php != null || plugins.length > 0 || activeTheme != null;

  return {
    core,
    php,
    activeTheme,
    plugins,
    themes,
    pluginAuditAvailable: hasInventoryData,
    source: "audit",
  };
}

export function partitionPlugins(plugins: WordPressComponent[]): {
  active: WordPressComponent[];
  inactive: WordPressComponent[];
} {
  return {
    active: plugins.filter((plugin) => plugin.active),
    inactive: plugins.filter((plugin) => !plugin.active),
  };
}

export function sortWordPressComponents(items: WordPressComponent[]): WordPressComponent[] {
  const statusOrder: Record<CheckStatus, number> = {
    fail: 0,
    warn: 1,
    pass: 2,
    na: 3,
  };

  const severityOrder: Record<UpdateSeverity, number> = {
    major: 0,
    unknown: 1,
    minor: 2,
    patch: 3,
    none: 4,
  };

  return [...items].sort((a, b) => {
    const statusDiff = statusOrder[a.status] - statusOrder[b.status];
    if (statusDiff !== 0) return statusDiff;
    const severityDiff =
      severityOrder[a.updateSeverity] - severityOrder[b.updateSeverity];
    if (severityDiff !== 0) return severityDiff;
    if (a.updateAvailable !== b.updateAvailable) {
      return a.updateAvailable ? -1 : 1;
    }
    if (a.active !== b.active) {
      return a.active ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
}

export function inventorySummary(inventory: WordPressInventory): {
  outdatedPlugins: number;
  majorPluginUpdates: number;
  minorPluginUpdates: number;
  patchPluginUpdates: number;
  inactivePlugins: number;
  inactiveOutdatedPlugins: number;
  outdatedThemes: number;
  coreUpdateAvailable: boolean;
  phpStatus: CheckStatus;
} {
  const { active, inactive } = partitionPlugins(inventory.plugins);
  const outdatedActive = active.filter((plugin) => plugin.updateAvailable);

  return {
    outdatedPlugins: outdatedActive.length,
    majorPluginUpdates: outdatedActive.filter(
      (plugin) => plugin.updateSeverity === "major" || plugin.updateSeverity === "unknown",
    ).length,
    minorPluginUpdates: outdatedActive.filter(
      (plugin) => plugin.updateSeverity === "minor",
    ).length,
    patchPluginUpdates: outdatedActive.filter(
      (plugin) => plugin.updateSeverity === "patch",
    ).length,
    inactivePlugins: inactive.length,
    inactiveOutdatedPlugins: inactive.filter((plugin) => plugin.updateAvailable).length,
    outdatedThemes: inventory.themes.filter((theme) => theme.updateAvailable).length,
    coreUpdateAvailable: inventory.core?.updateAvailable ?? false,
    phpStatus: inventory.php?.status ?? "na",
  };
}
