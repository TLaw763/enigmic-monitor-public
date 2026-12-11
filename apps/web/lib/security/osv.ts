import type {
  AlertCandidate,
  AlertSeverity,
  InstalledComponent,
} from "@/lib/security/types";
import { compareVersions } from "@/lib/security/versions";

// OSV.dev aggregates the GitHub Advisory Database (and more) for npm.
// Free, no key.
const OSV_API = "https://api.osv.dev/v1";
const BATCH_SIZE = 500;

export interface OsvVuln {
  id: string;
  summary?: string;
  aliases?: string[];
  published?: string;
  database_specific?: { severity?: string };
  affected?: {
    package?: { ecosystem?: string; name?: string };
    ranges?: { type?: string; events?: Record<string, string>[] }[];
  }[];
  references?: { type?: string; url?: string }[];
}

function osvSeverity(vuln: OsvVuln): AlertSeverity {
  if (vuln.id.startsWith("MAL-")) return "critical";
  switch (vuln.database_specific?.severity?.toUpperCase()) {
    case "CRITICAL":
      return "critical";
    case "HIGH":
      return "high";
    case "LOW":
      return "low";
    default:
      return "medium";
  }
}

/** Lowest "fixed" event above the installed version for this package. */
function fixedVersionFor(
  vuln: OsvVuln,
  name: string,
  installed: string,
): string | null {
  const fixes: string[] = [];
  for (const affected of vuln.affected ?? []) {
    if (affected.package?.ecosystem !== "npm" || affected.package.name !== name) {
      continue;
    }
    for (const range of affected.ranges ?? []) {
      for (const event of range.events ?? []) {
        if (event.fixed && compareVersions(event.fixed, installed) > 0) {
          fixes.push(event.fixed);
        }
      }
    }
  }
  return fixes.sort(compareVersions)[0] ?? null;
}

function advisoryUrl(vuln: OsvVuln): string {
  const advisory = vuln.references?.find((ref) => ref.type === "ADVISORY")?.url;
  if (vuln.id.startsWith("GHSA-")) {
    return `https://github.com/advisories/${vuln.id}`;
  }
  return advisory ?? `https://osv.dev/vulnerability/${vuln.id}`;
}

export function osvAlert(
  component: InstalledComponent,
  vuln: OsvVuln,
): AlertCandidate {
  const cve = vuln.aliases?.find((alias) => alias.startsWith("CVE-")) ?? null;
  const published = vuln.published ? new Date(vuln.published) : null;

  return {
    source: "osv",
    advisoryId: vuln.id,
    componentType: "npm",
    componentSlug: component.slug,
    componentName: component.name,
    installedVersion: component.version,
    fixedVersion: fixedVersionFor(vuln, component.slug, component.version),
    severity: osvSeverity(vuln),
    cvssScore: null,
    cve,
    title: `${component.name}: ${vuln.summary ?? vuln.id}`,
    url: advisoryUrl(vuln),
    activelyExploited: false,
    publishedAt: published && !Number.isNaN(published.getTime()) ? published : null,
  };
}

async function postJson(url: string, body: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "enigmic-monitor/1.0" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`OSV returned HTTP ${response.status}`);
  return response.json();
}

/**
 * Advisories for each component, keyed by `name@version`. Vulnerability
 * details are fetched once per id across all sites in the run.
 */
export async function queryOsv(
  components: InstalledComponent[],
): Promise<Map<string, OsvVuln[]>> {
  const unique = [
    ...new Map(components.map((c) => [`${c.slug}@${c.version}`, c])).values(),
  ];
  const idsByComponent = new Map<string, string[]>();

  for (let i = 0; i < unique.length; i += BATCH_SIZE) {
    const batch = unique.slice(i, i + BATCH_SIZE);
    const payload = (await postJson(`${OSV_API}/querybatch`, {
      queries: batch.map((c) => ({
        package: { name: c.slug, ecosystem: "npm" },
        version: c.version,
      })),
    })) as { results?: { vulns?: { id: string }[] }[] };

    batch.forEach((component, index) => {
      const ids = payload.results?.[index]?.vulns?.map((v) => v.id) ?? [];
      if (ids.length > 0) idsByComponent.set(`${component.slug}@${component.version}`, ids);
    });
  }

  const details = new Map<string, OsvVuln>();
  for (const id of new Set([...idsByComponent.values()].flat())) {
    const response = await fetch(`${OSV_API}/vulns/${encodeURIComponent(id)}`, {
      headers: { "User-Agent": "enigmic-monitor/1.0" },
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`OSV ${id} returned HTTP ${response.status}`);
    details.set(id, (await response.json()) as OsvVuln);
  }

  const result = new Map<string, OsvVuln[]>();
  for (const [key, ids] of idsByComponent) {
    result.set(
      key,
      ids.map((id) => details.get(id)).filter((v): v is OsvVuln => v != null),
    );
  }
  return result;
}
