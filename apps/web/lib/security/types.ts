export type AlertSeverity = "critical" | "high" | "medium" | "low";

export type AlertSource =
  | "wordfence"
  | "php"
  | "osv"
  | "node"
  | "vercel-bulletin";

export type ComponentType =
  | "core"
  | "plugin"
  | "theme"
  | "php"
  | "npm"
  | "node"
  | "platform";

/** A component installed on a site, as reported by the WordPress inventory. */
export interface InstalledComponent {
  type: ComponentType;
  /** Plugin/theme slug or npm package name; "wordpress" for core, "php" for PHP. */
  slug: string;
  name: string;
  version: string;
  active: boolean;
}

/** One vulnerability that applies to one installed component. */
export interface AlertCandidate {
  source: AlertSource;
  advisoryId: string;
  componentType: ComponentType;
  componentSlug: string;
  componentName: string;
  installedVersion: string;
  fixedVersion: string | null;
  severity: AlertSeverity;
  cvssScore: number | null;
  cve: string | null;
  title: string;
  url: string | null;
  activelyExploited: boolean;
  publishedAt: Date | null;
}

export const SEVERITY_RANK: Record<AlertSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export function severityAtLeast(
  severity: AlertSeverity,
  threshold: AlertSeverity,
): boolean {
  return SEVERITY_RANK[severity] <= SEVERITY_RANK[threshold];
}
