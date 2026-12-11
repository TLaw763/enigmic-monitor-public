import type { AlertCandidate } from "@/lib/security/types";

// CISA Known Exploited Vulnerabilities catalog: CVEs seen exploited in the wild.
const KEV_URL =
  "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";

export function parseKevCves(payload: unknown): Set<string> {
  const list = (payload as { vulnerabilities?: unknown } | null)?.vulnerabilities;
  const cves = new Set<string>();
  if (!Array.isArray(list)) return cves;

  for (const item of list) {
    const id = (item as { cveID?: unknown } | null)?.cveID;
    if (typeof id === "string") cves.add(id.toUpperCase());
  }
  return cves;
}

/** Flag alerts whose CVE is known-exploited and raise them to critical. */
export function applyKev(
  alerts: AlertCandidate[],
  exploited: Set<string>,
): AlertCandidate[] {
  return alerts.map((alert) =>
    alert.cve && exploited.has(alert.cve.toUpperCase())
      ? { ...alert, activelyExploited: true, severity: "critical" }
      : alert,
  );
}

export async function fetchKevCves(): Promise<Set<string>> {
  const response = await fetch(KEV_URL, {
    headers: { Accept: "application/json", "User-Agent": "enigmic-monitor/1.0" },
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`CISA KEV returned HTTP ${response.status}`);
  }
  return parseKevCves(await response.json());
}
