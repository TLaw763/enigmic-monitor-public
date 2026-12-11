import type {
  AlertCandidate,
  AlertSeverity,
  InstalledComponent,
} from "@/lib/security/types";
import { compareVersions, versionInRange } from "@/lib/security/versions";

// Wordfence Intelligence vulnerability data feed (v3). A free API key from
// wordfence.com (Account → Integrations) is required; the scanner feed is
// the smaller of the two and has everything matching needs.
export const WORDFENCE_FEED_URL =
  "https://www.wordfence.com/api/intelligence/v3/vulnerabilities/scanner";

const FEED_TIMEOUT_MS = 180_000;

interface WordfenceRange {
  from_version?: string;
  from_inclusive?: boolean;
  to_version?: string;
  to_inclusive?: boolean;
}

interface WordfenceSoftware {
  type?: string;
  name?: string;
  slug?: string;
  affected_versions?: Record<string, WordfenceRange>;
  patched?: boolean;
  patched_versions?: string[];
}

export interface WordfenceRecord {
  id?: string;
  title?: string;
  software?: WordfenceSoftware[];
  informational?: boolean;
  references?: string[];
  cvss?: { score?: number | string; rating?: string } | null;
  cve?: string | null;
  published?: string | null;
}

export interface WordfenceEntry {
  record: WordfenceRecord;
  software: WordfenceSoftware;
}

/** Feed entries grouped by `type:slug` (core uses `core:wordpress`). */
export type WordfenceIndex = Map<string, WordfenceEntry[]>;

export function componentKey(type: string, slug: string): string {
  return type === "core" ? "core:wordpress" : `${type}:${slug.toLowerCase()}`;
}

/**
 * Index the feed, keeping only components in `wanted` (the feed has tens of
 * thousands of records; sites use a few dozen slugs).
 */
export function indexWordfenceFeed(
  feed: unknown,
  wanted: Set<string>,
): WordfenceIndex {
  const index: WordfenceIndex = new Map();
  if (typeof feed !== "object" || feed == null) return index;

  const records = Array.isArray(feed) ? feed : Object.values(feed);
  for (const raw of records) {
    if (typeof raw !== "object" || raw == null) continue;
    const record = raw as WordfenceRecord;
    if (record.informational) continue;

    for (const software of record.software ?? []) {
      if (!software.type || (!software.slug && software.type !== "core")) {
        continue;
      }
      const key = componentKey(software.type, software.slug ?? "");
      if (!wanted.has(key)) continue;
      const list = index.get(key) ?? [];
      list.push({ record, software });
      index.set(key, list);
    }
  }

  return index;
}

function severityFromCvss(
  cvss: WordfenceRecord["cvss"],
): { severity: AlertSeverity; score: number | null } {
  const score =
    cvss?.score != null && Number.isFinite(Number(cvss.score))
      ? Number(cvss.score)
      : null;
  const rating = cvss?.rating?.toLowerCase();

  if (rating === "critical" || rating === "high" || rating === "medium" || rating === "low") {
    return { severity: rating, score };
  }
  if (score == null) return { severity: "medium", score };
  if (score >= 9) return { severity: "critical", score };
  if (score >= 7) return { severity: "high", score };
  if (score >= 4) return { severity: "medium", score };
  return { severity: "low", score };
}

function lowestFixAbove(
  installed: string,
  patchedVersions: string[] | undefined,
): string | null {
  const candidates = (patchedVersions ?? [])
    .filter((version) => compareVersions(version, installed) > 0)
    .sort(compareVersions);
  return candidates[0] ?? null;
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function matchWordfence(
  components: InstalledComponent[],
  index: WordfenceIndex,
): AlertCandidate[] {
  const alerts: AlertCandidate[] = [];

  for (const component of components) {
    const entries = index.get(componentKey(component.type, component.slug));
    if (!entries) continue;

    for (const { record, software } of entries) {
      const ranges = Object.values(software.affected_versions ?? {});
      const affected = ranges.some((range) =>
        versionInRange(component.version, {
          fromVersion: range.from_version,
          fromInclusive: range.from_inclusive,
          toVersion: range.to_version,
          toInclusive: range.to_inclusive,
        }),
      );
      if (!affected || !record.id) continue;

      const { severity, score } = severityFromCvss(record.cvss);
      alerts.push({
        source: "wordfence",
        advisoryId: record.id,
        componentType: component.type,
        componentSlug: component.slug,
        componentName: component.name,
        installedVersion: component.version,
        fixedVersion: lowestFixAbove(component.version, software.patched_versions),
        severity,
        cvssScore: score,
        cve: record.cve ?? null,
        title: record.title ?? `${component.name} vulnerability`,
        url:
          record.references?.[0] ??
          `https://www.wordfence.com/threat-intel/vulnerabilities/id/${record.id}`,
        activelyExploited: false,
        publishedAt: parseDate(record.published),
      });
    }
  }

  return alerts;
}

// The feed is large and rate-limited; the hourly scan reuses it for 6 hours.
const FEED_MAX_AGE_MS = 6 * 3_600_000;
let cachedFeed: { at: number; data: unknown } | null = null;

export async function fetchWordfenceFeedCached(
  apiKey: string,
  now: number = Date.now(),
): Promise<unknown> {
  if (cachedFeed && now - cachedFeed.at < FEED_MAX_AGE_MS) return cachedFeed.data;
  const data = await fetchWordfenceFeed(apiKey);
  cachedFeed = { at: now, data };
  return data;
}

export async function fetchWordfenceFeed(apiKey: string): Promise<unknown> {
  const response = await fetch(WORDFENCE_FEED_URL, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
      "User-Agent": "enigmic-monitor/1.0",
    },
    signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Wordfence feed returned HTTP ${response.status}`);
  }
  return response.json();
}
