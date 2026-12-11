import type { AuditFinding, AuditReport } from "@/lib/types";
import { isSameSite } from "@/lib/same-site";
import {
  detectPluginConflicts,
  pluginConflictFindings,
} from "@/lib/wordpress-plugin-conflicts";
import {
  parseWordPressInventory,
  type WordPressInventory,
} from "@/lib/wordpress-inventory";

const MAX_REDIRECTS = 5;
const HEALTH_PATH = "/wp-json/enigmic/v1/health";
const AUDIT_PATH = "/wp-json/enigmic/v1/audit";
const HEALTH_TIMEOUT_MS = 15_000;
const AUDIT_TIMEOUT_MS = 120_000;

export interface WordPressPluginHealth {
  ok: boolean;
  pluginVersion?: string;
  wordpressVersion?: string;
  siteUrl?: string;
  message?: string;
  raw?: Record<string, unknown>;
}

export interface WordPressPluginAuditResult {
  health: WordPressPluginHealth;
  report: AuditReport | null;
  error: string | null;
}

function buildPluginUrl(baseUrl: string, path: string): string {
  const normalized = baseUrl.replace(/\/$/, "");
  return `${normalized}${path}`;
}

async function fetchPluginJson<T>(
  url: string,
  apiKey: string | null,
  timeoutMs: number = AUDIT_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": "enigmic-monitor/1.0",
    };
    if (apiKey) {
      headers["X-Enigmic-Audit-Key"] = apiKey;
    }

    // Redirects are followed by hand so the API key only ever goes to the
    // site it belongs to. A redirect to another host is refused.
    let target = url;
    let response: Response;
    for (let hop = 0; ; hop++) {
      response = await fetch(target, {
        method: "GET",
        headers,
        signal: controller.signal,
        cache: "no-store",
        redirect: "manual",
      });
      const location = response.headers.get("location");
      if (response.status < 300 || response.status >= 400 || !location) break;

      const next = new URL(location, target).toString();
      if (!isSameSite(url, next)) {
        throw new Error(
          `Plugin request was redirected to another site (${new URL(next).host}); not followed`,
        );
      }
      if (hop >= MAX_REDIRECTS) {
        throw new Error("Plugin request was redirected too many times");
      }
      target = next;
    }

    const text = await response.text();
    let payload: unknown = null;

    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      throw new Error(`Plugin returned non-JSON response (${response.status})`);
    }

    if (!response.ok) {
      const message =
        typeof payload === "object" &&
        payload != null &&
        "message" in payload &&
        typeof (payload as { message?: unknown }).message === "string"
          ? (payload as { message: string }).message
          : `Plugin request failed with HTTP ${response.status}`;
      throw new Error(message);
    }

    return payload as T;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(
        `Plugin request timed out after ${Math.round(timeoutMs / 1000)}s`,
      );
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

function normalizeHealth(payload: Record<string, unknown>): WordPressPluginHealth {
  const installed = payload.installed === true;
  const ok =
    payload.ok === true ||
    payload.status === "ok" ||
    payload.healthy === true ||
    payload.success === true ||
    installed;

  return {
    ok,
    pluginVersion:
      typeof payload.plugin_version === "string"
        ? payload.plugin_version
        : typeof payload.pluginVersion === "string"
          ? payload.pluginVersion
          : typeof payload.version === "string"
            ? payload.version
            : undefined,
    wordpressVersion:
      typeof payload.wordpress_version === "string"
        ? payload.wordpress_version
        : typeof payload.wordpressVersion === "string"
          ? payload.wordpressVersion
          : undefined,
    siteUrl:
      typeof payload.site_url === "string"
        ? payload.site_url
        : typeof payload.siteUrl === "string"
          ? payload.siteUrl
          : undefined,
    message:
      typeof payload.message === "string"
        ? payload.message
        : installed
          ? "Enigmic Audit Helper is installed"
          : undefined,
    raw: payload,
  };
}

function normalizeSeverity(value: unknown): "blocker" | "high" | "medium" {
  if (value === "blocker" || value === "high" || value === "medium") {
    return value;
  }
  return "medium";
}

function inventoryFindings(
  inventory: WordPressInventory,
  baseUrl: string,
): AuditFinding[] {
  const findings: AuditFinding[] = [];

  if (inventory.core?.updateAvailable) {
    findings.push({
      severity: "high",
      code: "wp-core-outdated",
      title: `WordPress ${inventory.core.version} is out of date`,
      detail:
        inventory.core.latestVersion != null
          ? `Latest available version is ${inventory.core.latestVersion}.`
          : "A WordPress core update is available.",
      url: baseUrl,
    });
  }

  if (inventory.php?.status === "fail") {
    findings.push({
      severity: "high",
      code: "wp-php-outdated",
      title: `PHP ${inventory.php.version} is outdated`,
      detail: inventory.php.detail,
      url: baseUrl,
    });
  } else if (inventory.php?.status === "warn") {
    findings.push({
      severity: "medium",
      code: "wp-php-needs-upgrade",
      title: `PHP ${inventory.php.version} should be upgraded`,
      detail: inventory.php.detail,
      url: baseUrl,
    });
  }

  if (inventory.activeTheme?.updateAvailable) {
    findings.push({
      severity: "medium",
      code: "wp-theme-outdated",
      title: `${inventory.activeTheme.name} theme is out of date`,
      detail: inventory.activeTheme.detail,
      url: baseUrl,
    });
  }

  for (const plugin of inventory.plugins) {
    if (!plugin.active) {
      findings.push({
        severity: "medium",
        code: "wp-plugin-inactive",
        title: `${plugin.name} is installed but inactive`,
        detail: plugin.detail,
        url: baseUrl,
      });
      continue;
    }

    if (!plugin.updateAvailable) continue;

    const isSecurityPlugin =
      plugin.slug != null && /security|wordfence|sucuri|ithemes/i.test(plugin.slug);

    let severity: "high" | "medium" = "medium";
    if (
      plugin.updateSeverity === "major" ||
      plugin.updateSeverity === "unknown" ||
      isSecurityPlugin
    ) {
      severity = "high";
    }

    findings.push({
      severity,
      code: "wp-plugin-outdated",
      title: `${plugin.name} ${plugin.version} is out of date`,
      detail: plugin.detail,
      url: baseUrl,
    });
  }

  const conflicts = detectPluginConflicts(inventory.plugins);
  for (const conflict of pluginConflictFindings(conflicts, baseUrl)) {
    findings.push(conflict);
  }

  return findings;
}

function normalizePluginReport(
  payload: Record<string, unknown>,
  baseUrl: string,
): AuditReport {
  const findingsRaw = Array.isArray(payload.findings)
    ? payload.findings
    : Array.isArray(payload.issues)
      ? payload.issues
      : [];

  const findings: AuditFinding[] = findingsRaw
    .filter((item): item is Record<string, unknown> =>
      typeof item === "object" && item != null,
    )
    .map((item) => ({
      severity: normalizeSeverity(item.severity),
      code: String(item.code ?? item.id ?? "wp-plugin"),
      title: String(item.title ?? item.message ?? "WordPress plugin finding"),
      detail: String(item.detail ?? item.description ?? ""),
      url: String(item.url ?? baseUrl),
    }));

  const metaRaw =
    typeof payload.meta === "object" && payload.meta != null
      ? (payload.meta as Record<string, unknown>)
      : {};

  const inventorySource = {
    ...metaRaw,
    ...payload,
    plugins:
      metaRaw.plugins ??
      payload.plugins ??
      metaRaw.installed_plugins ??
      payload.installed_plugins,
    themes:
      metaRaw.themes ??
      payload.themes ??
      metaRaw.installed_themes ??
      payload.installed_themes,
    wordpress_version:
      metaRaw.wordpress_version ??
      payload.wordpress_version ??
      payload.wordpressVersion,
    php_version:
      metaRaw.php_version ?? payload.php_version ?? payload.phpVersion,
  };

  const inventory = parseWordPressInventory(inventorySource);
  const inventoryIssues = inventory ? inventoryFindings(inventory, baseUrl) : [];
  const mergedFindings = [...findings];

  for (const finding of inventoryIssues) {
    const key = `${finding.code}:${finding.title}`;
    if (!mergedFindings.some((item) => `${item.code}:${item.title}` === key)) {
      mergedFindings.push(finding);
    }
  }

  return {
    target: String(payload.target ?? baseUrl),
    summary: {
      blocker:
        mergedFindings.filter((f) => f.severity === "blocker").length,
      high:
        mergedFindings.filter((f) => f.severity === "high").length,
      medium:
        mergedFindings.filter((f) => f.severity === "medium").length,
    },
    meta: {
      pages_checked: Number(metaRaw.pages_checked ?? metaRaw.pagesChecked ?? 0),
      discovery: "wordpress-plugin",
      scripts_checked: Number(metaRaw.scripts_checked ?? 0),
      js_kb: Number(metaRaw.js_kb ?? 0),
      browser: false,
      platform: "wordpress",
      notes: Array.isArray(metaRaw.notes)
        ? metaRaw.notes.filter((note): note is string => typeof note === "string")
        : ["Audit data collected via Enigmic Audit Helper plugin."],
      wordpress_inventory: inventorySource,
      ...metaRaw,
    },
    findings: mergedFindings,
  };
}

export async function checkWordPressPluginHealth(
  baseUrl: string,
  apiKey: string,
): Promise<WordPressPluginHealth> {
  const url = buildPluginUrl(baseUrl, HEALTH_PATH);
  const payload = await fetchPluginJson<Record<string, unknown>>(
    url,
    null,
    HEALTH_TIMEOUT_MS,
  );
  const health = normalizeHealth(payload);
  if (!health.ok) {
    throw new Error(health.message ?? "WordPress plugin health check failed");
  }
  return health;
}

export async function runWordPressPluginAudit(
  baseUrl: string,
  apiKey: string,
): Promise<WordPressPluginAuditResult> {
  let health: WordPressPluginHealth = { ok: false };

  try {
    health = await checkWordPressPluginHealth(baseUrl, apiKey);
    const auditUrl = buildPluginUrl(baseUrl, AUDIT_PATH);
    const payload = await fetchPluginJson<Record<string, unknown>>(
      auditUrl,
      apiKey,
      AUDIT_TIMEOUT_MS,
    );
    const report = normalizePluginReport(payload, baseUrl);

    return {
      health,
      report,
      error: null,
    };
  } catch (err) {
    return {
      health,
      report: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function mergeAuditReports(
  primary: AuditReport,
  plugin: AuditReport,
): AuditReport {
  const seen = new Set<string>();
  const mergedFindings = [...primary.findings, ...plugin.findings].filter(
    (finding) => {
      const key = `${finding.code}:${finding.url}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
  );

  return {
    target: primary.target,
    summary: {
      blocker: mergedFindings.filter((f) => f.severity === "blocker").length,
      high: mergedFindings.filter((f) => f.severity === "high").length,
      medium: mergedFindings.filter((f) => f.severity === "medium").length,
    },
    meta: {
      ...primary.meta,
      wordpress_plugin: true,
      wordpress_plugin_meta: plugin.meta,
      wordpress_inventory:
        plugin.meta.wordpress_inventory ?? plugin.meta,
      notes: [
        ...primary.meta.notes,
        "Merged with Enigmic Audit Helper plugin results.",
      ],
    },
    findings: mergedFindings,
  };
}
