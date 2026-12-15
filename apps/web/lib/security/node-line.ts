import semver from "semver";
import type { AlertCandidate } from "@/lib/security/types";

const NODE_SCHEDULE_URL =
  "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json";

/** Warn this many days before a Node major reaches end-of-life. */
const EOL_WARNING_DAYS = 120;

export interface NodeMajor {
  major: number;
  lts: Date | null;
  end: Date;
}

/** nodejs/Release schedule.json -> majors with LTS start and end dates. */
export function parseNodeSchedule(payload: unknown): NodeMajor[] {
  if (typeof payload !== "object" || payload == null) return [];

  const majors: NodeMajor[] = [];
  for (const [key, raw] of Object.entries(payload as Record<string, unknown>)) {
    const match = key.match(/^v(\d+)$/);
    const entry = (raw ?? {}) as { lts?: unknown; end?: unknown };
    if (!match || typeof entry.end !== "string") continue;
    majors.push({
      major: Number(match[1]),
      lts: typeof entry.lts === "string" ? new Date(entry.lts) : null,
      end: new Date(entry.end),
    });
  }
  return majors.sort((a, b) => a.major - b.major);
}

/** "22.x" -> 22 */
export function parseNodeSetting(setting: string | null | undefined): number | null {
  const match = setting?.match(/^(\d+)/);
  return match ? Number(match[1]) : null;
}

/**
 * The Node major Vercel actually uses. An `engines.node` range in
 * package.json overrides the project setting, and Vercel then picks the
 * newest LTS major that satisfies it (`>=22` runs on 24.x even when the
 * setting says 22.x).
 */
export function effectiveNodeMajor(
  projectSetting: string | null | undefined,
  enginesNode: string | null | undefined,
  schedule: NodeMajor[],
  now: Date = new Date(),
): number | null {
  const fromSetting = parseNodeSetting(projectSetting);
  if (!enginesNode || !semver.validRange(enginesNode)) return fromSetting;

  const candidates = schedule
    .filter((m) => m.lts != null && m.lts <= now && m.end > now)
    .filter((m) => semver.intersects(enginesNode, `${m.major}.x`))
    .map((m) => m.major);
  return candidates.length > 0 ? Math.max(...candidates) : fromSetting;
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function matchNodeLine(
  major: number,
  schedule: NodeMajor[],
  now: Date = new Date(),
): AlertCandidate[] {
  const entry = schedule.find((m) => m.major === major);
  if (!entry) return [];

  const base = {
    source: "node" as const,
    componentType: "node" as const,
    componentSlug: "node",
    componentName: "Node.js",
    installedVersion: `${major}.x`,
    cvssScore: null,
    cve: null,
    url: "https://nodejs.org/en/about/previous-releases",
    activelyExploited: false,
  };

  if (entry.end <= now) {
    return [
      {
        ...base,
        advisoryId: `node-eol-${major}`,
        fixedVersion: null,
        severity: "high",
        title: `Node.js ${major} is end-of-life since ${isoDate(entry.end)} and gets no security fixes`,
        publishedAt: entry.end,
      },
    ];
  }

  const daysLeft = (entry.end.getTime() - now.getTime()) / 86_400_000;
  if (daysLeft <= EOL_WARNING_DAYS) {
    return [
      {
        ...base,
        advisoryId: `node-eol-soon-${major}`,
        fixedVersion: null,
        severity: "medium",
        title: `Node.js ${major} reaches end-of-life on ${isoDate(entry.end)}: plan the move to a newer LTS`,
        publishedAt: null,
      },
    ];
  }

  return [];
}

export async function fetchNodeSchedule(): Promise<NodeMajor[]> {
  const response = await fetch(NODE_SCHEDULE_URL, {
    headers: { "User-Agent": "enigmic-monitor/1.0" },
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Node release schedule returned HTTP ${response.status}`);
  }
  return parseNodeSchedule(await response.json());
}
