import type { AlertCandidate, InstalledComponent } from "@/lib/security/types";
import { compareVersions, majorMinor } from "@/lib/security/versions";

const PHP_RELEASES_URL = "https://www.php.net/releases/index.php";
const PHP_STATES_URL = "https://www.php.net/releases/states.php";
const FETCH_TIMEOUT_MS = 30_000;

export interface PhpRelease {
  version: string;
  security: boolean;
  date: Date | null;
}

export interface PhpBranchStatus {
  branch: string;
  isEol: boolean;
  eolFrom: string | null;
}

/** php.net's `?json&version=8.3&max=N` response -> releases, newest first. */
export function parsePhpReleases(payload: unknown): PhpRelease[] {
  if (typeof payload !== "object" || payload == null) return [];

  return Object.entries(payload as Record<string, unknown>)
    .map(([version, raw]) => {
      const entry = (raw ?? {}) as { tags?: unknown; date?: unknown };
      const tags = Array.isArray(entry.tags) ? entry.tags : [];
      const date =
        typeof entry.date === "string" ? new Date(entry.date) : null;
      return {
        version,
        security: tags.includes("security"),
        date: date && !Number.isNaN(date.getTime()) ? date : null,
      };
    })
    .sort((a, b) => compareVersions(b.version, a.version));
}

/**
 * php.net's states.php (`{"8": {"8.1": {"state": "eol",
 * "security_support_end": "2025-12-31T00:00:00+00:00"}}}`) -> branch statuses.
 */
export function parsePhpBranches(
  payload: unknown,
  now: Date = new Date(),
): PhpBranchStatus[] {
  if (typeof payload !== "object" || payload == null) return [];
  const statuses: PhpBranchStatus[] = [];

  for (const major of Object.values(payload as Record<string, unknown>)) {
    if (typeof major !== "object" || major == null) continue;
    for (const [branch, raw] of Object.entries(major as Record<string, unknown>)) {
      const entry = (raw ?? {}) as { state?: unknown; security_support_end?: unknown };
      const end =
        typeof entry.security_support_end === "string"
          ? new Date(entry.security_support_end)
          : null;
      const validEnd = end && !Number.isNaN(end.getTime()) ? end : null;
      statuses.push({
        branch,
        isEol: entry.state === "eol" || (validEnd != null && validEnd < now),
        eolFrom: validEnd ? validEnd.toISOString().slice(0, 10) : null,
      });
    }
  }
  return statuses;
}

export function matchPhp(
  php: InstalledComponent,
  branchReleases: PhpRelease[],
  branches: PhpBranchStatus[],
): AlertCandidate[] {
  const branch = majorMinor(php.version);
  if (!branch) return [];

  const alerts: AlertCandidate[] = [];
  const base = {
    componentType: "php" as const,
    componentSlug: "php",
    componentName: "PHP",
    installedVersion: php.version,
    cvssScore: null,
    cve: null,
    activelyExploited: false,
  };

  // Newer releases on the same branch that php.net tags as security fixes.
  const missedSecurity = branchReleases.filter(
    (release) =>
      release.security && compareVersions(release.version, php.version) > 0,
  );
  const latestSecurity = missedSecurity[0];
  if (latestSecurity) {
    alerts.push({
      ...base,
      source: "php",
      // Keyed by the newest fix so each new PHP security release raises a
      // fresh alert (and the superseded one resolves).
      advisoryId: `php-security-${latestSecurity.version}`,
      fixedVersion: latestSecurity.version,
      severity: "high",
      title: `PHP ${php.version} is missing ${missedSecurity.length} security release${missedSecurity.length === 1 ? "" : "s"} (latest ${latestSecurity.version})`,
      url: `https://www.php.net/ChangeLog-${branch.split(".")[0]}.php#${latestSecurity.version}`,
      publishedAt: latestSecurity.date,
    });
  }

  const status = branches.find((item) => item.branch === branch);
  if (status?.isEol) {
    alerts.push({
      ...base,
      source: "php",
      advisoryId: `php-eol-${branch}`,
      fixedVersion: null,
      severity: "high",
      title: `PHP ${branch} is end-of-life${status.eolFrom ? ` since ${status.eolFrom}` : ""} and gets no security fixes`,
      url: "https://www.php.net/supported-versions.php",
      publishedAt: status.eolFrom ? new Date(status.eolFrom) : null,
    });
  }

  return alerts;
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "enigmic-monitor/1.0" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`${new URL(url).host} returned HTTP ${response.status}`);
  }
  return response.json();
}

export async function fetchPhpBranchReleases(
  branch: string,
): Promise<PhpRelease[]> {
  const url = `${PHP_RELEASES_URL}?json&version=${encodeURIComponent(branch)}&max=100`;
  return parsePhpReleases(await fetchJson(url));
}

export async function fetchPhpBranches(): Promise<PhpBranchStatus[]> {
  return parsePhpBranches(await fetchJson(PHP_STATES_URL));
}
