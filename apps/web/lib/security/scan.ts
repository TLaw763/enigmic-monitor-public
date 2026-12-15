import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  notLike,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/lib/db";
import { auditRuns, sites, vulnerabilityAlerts } from "@/lib/db/schema";
import { parseWordPressInventory } from "@/lib/wordpress-inventory";
import { inventoryComponents } from "@/lib/security/components";
import { applyKev, fetchKevCves } from "@/lib/security/kev";
import {
  alertThreshold,
  isUrgent,
  sendAlertDigest,
  sendNotice,
  type NotifiableAlert,
} from "@/lib/security/notify";
import {
  fetchPhpBranchReleases,
  fetchPhpBranches,
  matchPhp,
  type PhpBranchStatus,
  type PhpRelease,
} from "@/lib/security/php";
import {
  type AlertCandidate,
  type AlertSeverity,
  type AlertSource,
  type InstalledComponent,
  SEVERITY_RANK,
} from "@/lib/security/types";
import { majorMinor } from "@/lib/security/versions";
import {
  effectiveNodeMajor,
  fetchNodeSchedule,
  matchNodeLine,
  type NodeMajor,
} from "@/lib/security/node-line";
import { osvAlert, queryOsv, type OsvVuln } from "@/lib/security/osv";
import {
  bulletinAppliesToApp,
  fetchBulletinPackages,
  fetchVercelBulletins,
  matchBulletins,
} from "@/lib/security/vercel";
import { loadVercelApp, type VercelAppInventory } from "@/lib/security/vercel-app";
import {
  componentKey,
  fetchWordfenceFeedCached,
  indexWordfenceFeed,
  matchWordfence,
  type WordfenceIndex,
} from "@/lib/security/wordfence";

export interface VulnerabilityScanSummary {
  sitesChecked: number;
  openAlerts: number;
  newAlerts: number;
  notified: number;
  errors: string[];
}

interface SiteInventory {
  siteId: string;
  siteName: string;
  components: InstalledComponent[];
}

const RUNS_TO_SEARCH = 5;

async function loadSiteInventories(): Promise<SiteInventory[]> {
  const wordpressSites = await db.query.sites.findMany({
    where: and(eq(sites.enabled, true), eq(sites.platform, "wordpress")),
    with: {
      auditRuns: {
        where: eq(auditRuns.status, "completed"),
        orderBy: [desc(auditRuns.createdAt)],
        limit: RUNS_TO_SEARCH,
        columns: { meta: true },
      },
    },
  });

  const result: SiteInventory[] = [];
  for (const site of wordpressSites) {
    // Newest completed run that carried plugin inventory data.
    for (const run of site.auditRuns) {
      const inventory = parseWordPressInventory(
        run.meta as Record<string, unknown> | null,
      );
      if (inventory?.pluginAuditAvailable) {
        result.push({
          siteId: site.id,
          siteName: site.name,
          components: inventoryComponents(inventory),
        });
        break;
      }
    }
  }
  return result;
}

/** Open = still present and not reviewed away. */
const OPEN_ALERT = and(
  isNull(vulnerabilityAlerts.resolvedAt),
  isNull(vulnerabilityAlerts.dismissedAt),
);

async function upsertAlerts(siteId: string, alerts: AlertCandidate[], now: Date) {
  for (const alert of alerts) {
    await db
      .insert(vulnerabilityAlerts)
      .values({ siteId, ...alert, firstSeenAt: now, lastSeenAt: now })
      .onConflictDoUpdate({
        target: [
          vulnerabilityAlerts.siteId,
          vulnerabilityAlerts.source,
          vulnerabilityAlerts.advisoryId,
          vulnerabilityAlerts.componentSlug,
        ],
        set: {
          componentName: alert.componentName,
          installedVersion: alert.installedVersion,
          fixedVersion: alert.fixedVersion,
          severity: alert.severity,
          cvssScore: alert.cvssScore,
          cve: alert.cve,
          title: alert.title,
          url: alert.url,
          activelyExploited: alert.activelyExploited,
          publishedAt: alert.publishedAt,
          lastSeenAt: now,
          resolvedAt: null,
          // Re-notify when an open advisory becomes known-exploited, and
          // bring it back if it had been reviewed: the risk has changed.
          notifiedAt: sql`CASE WHEN excluded.actively_exploited AND NOT ${vulnerabilityAlerts.activelyExploited} THEN NULL ELSE ${vulnerabilityAlerts.notifiedAt} END`,
          dismissedAt: sql`CASE WHEN excluded.actively_exploited AND NOT ${vulnerabilityAlerts.activelyExploited} THEN NULL ELSE ${vulnerabilityAlerts.dismissedAt} END`,
        },
      });
  }

  // A platform bulletin is reviewed once for the whole workspace, so one
  // that first shows up on this site now (a new site, or a new Vercel app)
  // takes over the review its sibling sites already have.
  await db.execute(sql`
    UPDATE vulnerability_alerts AS a
    SET dismissed_at = r.dismissed_at,
        dismissed_by = r.dismissed_by,
        dismiss_note = r.dismiss_note
    FROM (
      SELECT DISTINCT ON (o.source, o.advisory_id)
        o.source, o.advisory_id, o.dismissed_at, o.dismissed_by, o.dismiss_note
      FROM vulnerability_alerts o
      JOIN sites os ON os.id = o.site_id
      WHERE o.component_type = 'platform'
        AND o.dismissed_at IS NOT NULL
        AND o.site_id <> ${siteId}
        AND os.team_id = (SELECT team_id FROM sites WHERE id = ${siteId})
      ORDER BY o.source, o.advisory_id, o.dismissed_at DESC
    ) r
    WHERE a.site_id = ${siteId}
      AND a.component_type = 'platform'
      AND a.source = r.source
      AND a.advisory_id = r.advisory_id
      AND a.dismissed_at IS NULL
      AND a.first_seen_at = ${now.toISOString()}
  `);
}

async function notifyPending(): Promise<number> {
  const threshold = alertThreshold();
  const severities = (Object.keys(SEVERITY_RANK) as AlertSeverity[]).filter(
    (severity) => SEVERITY_RANK[severity] <= SEVERITY_RANK[threshold],
  );

  const pending = await db
    .select({
      id: vulnerabilityAlerts.id,
      siteId: vulnerabilityAlerts.siteId,
      siteName: sites.name,
      source: vulnerabilityAlerts.source,
      advisoryId: vulnerabilityAlerts.advisoryId,
      severity: vulnerabilityAlerts.severity,
      title: vulnerabilityAlerts.title,
      componentName: vulnerabilityAlerts.componentName,
      installedVersion: vulnerabilityAlerts.installedVersion,
      fixedVersion: vulnerabilityAlerts.fixedVersion,
      activelyExploited: vulnerabilityAlerts.activelyExploited,
      url: vulnerabilityAlerts.url,
    })
    .from(vulnerabilityAlerts)
    .innerJoin(sites, eq(vulnerabilityAlerts.siteId, sites.id))
    .where(
      and(
        isNull(vulnerabilityAlerts.resolvedAt),
        isNull(vulnerabilityAlerts.dismissedAt),
        isNull(vulnerabilityAlerts.notifiedAt),
        // Known-exploited always notifies, whatever its severity.
        or(
          inArray(vulnerabilityAlerts.severity, severities),
          eq(vulnerabilityAlerts.activelyExploited, true),
        ),
      ),
    );

  if (pending.length === 0) return 0;

  // Urgent alerts (critical or known-exploited) go out on their own so they
  // can ring through; each digest is marked notified only once delivered.
  const urgent = pending.filter(isUrgent);
  const normal = pending.filter((alert) => !isUrgent(alert));
  let notified = 0;
  for (const [group, isUrgentGroup] of [
    [urgent, true],
    [normal, false],
  ] as const) {
    if (group.length === 0) continue;
    if (!(await sendAlertDigest(group as NotifiableAlert[], isUrgentGroup))) continue;
    await db
      .update(vulnerabilityAlerts)
      .set({ notifiedAt: new Date() })
      .where(
        inArray(
          vulnerabilityAlerts.id,
          group.map((alert) => alert.id),
        ),
      );
    notified += group.length;
  }
  return notified;
}

/** The last scan in this process, for the daily heartbeat. */
let lastScan: { at: Date; summary: VulnerabilityScanSummary } | null = null;

/**
 * Daily check-in at low priority (no sound). It says loudly when the hourly
 * scan hasn't run for 3 hours or its last run had errors, so a broken monitor
 * doesn't look like a quiet one; a missing heartbeat means the worker is down.
 */
export async function sendHeartbeat(now: Date = new Date()): Promise<boolean> {
  const open = await db
    .select({
      severity: vulnerabilityAlerts.severity,
      count: sql<number>`count(*)::int`,
    })
    .from(vulnerabilityAlerts)
    .where(OPEN_ALERT)
    .groupBy(vulnerabilityAlerts.severity);
  const counts = (Object.keys(SEVERITY_RANK) as AlertSeverity[])
    .map((severity) => {
      const row = open.find((r) => r.severity === severity);
      return row && row.count > 0 ? `${row.count} ${severity}` : null;
    })
    .filter(Boolean);

  const stale = !lastScan || now.getTime() - lastScan.at.getTime() > 3 * 3_600_000;
  const errors = lastScan?.summary.errors ?? [];
  const lines = [
    lastScan
      ? `Last scan ${lastScan.at.toISOString().slice(0, 16).replace("T", " ")} UTC: ${lastScan.summary.sitesChecked} site(s) checked`
      : "No scan has finished since the worker started",
    `Open alerts: ${counts.length > 0 ? counts.join(", ") : "none"}`,
    ...errors.map((error) => `Error: ${error}`),
  ];

  const healthy = !stale && errors.length === 0;
  return sendNotice(
    healthy ? "Enigmic Monitor: all quiet" : "Enigmic Monitor needs a look",
    lines.join("\n"),
    healthy ? 2 : 3,
  );
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Alerts found for one site, and which sources loaded fine for it. */
interface SiteScan {
  siteId: string;
  candidates: AlertCandidate[];
  healthy: Set<AlertSource>;
  /** False when php.net's branch states failed, so php-eol alerts must stay. */
  phpEolKnown: boolean;
}

async function scanWordPressSites(errors: string[]): Promise<SiteScan[]> {
  const inventories = await loadSiteInventories();
  const allComponents = inventories.flatMap((site) => site.components);
  const healthy = new Set<AlertSource>();

  // Wordfence: core, plugins, themes.
  let wordfenceIndex: WordfenceIndex = new Map();
  const wanted = new Set(
    allComponents
      .filter((component) => component.type !== "php")
      .map((component) => componentKey(component.type, component.slug)),
  );
  const wordfenceKey = process.env.WORDFENCE_API_KEY;
  if (inventories.length > 0 && !wordfenceKey) {
    errors.push("WORDFENCE_API_KEY is not set: WordPress core/plugin/theme checks skipped");
  } else if (wordfenceKey && wanted.size > 0) {
    try {
      wordfenceIndex = indexWordfenceFeed(await fetchWordfenceFeedCached(wordfenceKey), wanted);
      healthy.add("wordfence");
    } catch (err) {
      errors.push(`Wordfence feed: ${errorText(err)}`);
    }
  }

  // PHP: security releases per branch in use, plus end-of-life branches.
  const phpReleases = new Map<string, PhpRelease[]>();
  let phpBranches: PhpBranchStatus[] = [];
  const branchesInUse = new Set(
    allComponents
      .filter((component) => component.type === "php")
      .map((component) => majorMinor(component.version))
      .filter((branch): branch is string => branch != null),
  );
  let phpEolKnown = false;
  if (branchesInUse.size > 0) {
    try {
      for (const branch of branchesInUse) {
        phpReleases.set(branch, await fetchPhpBranchReleases(branch));
      }
      healthy.add("php");
    } catch (err) {
      errors.push(`PHP release data: ${errorText(err)}`);
    }
    try {
      phpBranches = await fetchPhpBranches();
      phpEolKnown = true;
    } catch (err) {
      errors.push(`PHP end-of-life data: ${errorText(err)}`);
    }
  }

  return inventories.map((site) => {
    const candidates: AlertCandidate[] = [];
    if (healthy.has("wordfence")) {
      candidates.push(...matchWordfence(site.components, wordfenceIndex));
    }
    if (healthy.has("php")) {
      for (const php of site.components.filter((c) => c.type === "php")) {
        const branch = majorMinor(php.version);
        candidates.push(
          ...matchPhp(php, (branch && phpReleases.get(branch)) || [], phpBranches),
        );
      }
    }
    return { siteId: site.siteId, candidates, healthy, phpEolKnown };
  });
}

async function scanVercelSites(errors: string[]): Promise<SiteScan[]> {
  const vercelSites = await db.query.sites.findMany({
    where: and(
      eq(sites.enabled, true),
      eq(sites.platform, "vercel"),
      isNotNull(sites.vercelProject),
    ),
    columns: { id: true, vercelProject: true },
  });
  if (vercelSites.length === 0) return [];

  // Shared feeds, fetched once per run.
  let bulletins: AlertCandidate[] | null = null;
  // npm packages each bulletin is about, by slug. A bulletin whose text
  // couldn't be read has no entry and so stays raised on every app.
  const bulletinPackages = new Map<string, string[]>();
  try {
    bulletins = matchBulletins(await fetchVercelBulletins());
    for (const bulletin of bulletins) {
      if (!bulletin.url) continue;
      try {
        bulletinPackages.set(
          bulletin.advisoryId,
          await fetchBulletinPackages(bulletin.url),
        );
      } catch (err) {
        errors.push(`Vercel bulletin text: ${errorText(err)}`);
      }
    }
  } catch (err) {
    errors.push(`Vercel bulletins: ${errorText(err)}`);
  }

  let schedule: NodeMajor[] | null = null;
  try {
    schedule = await fetchNodeSchedule();
  } catch (err) {
    errors.push(`Node release schedule: ${errorText(err)}`);
  }

  const apps = new Map<string, VercelAppInventory>();
  for (const site of vercelSites) {
    try {
      apps.set(site.id, await loadVercelApp(site.vercelProject!));
    } catch (err) {
      errors.push(`Vercel app ${site.vercelProject}: ${errorText(err)}`);
    }
  }

  let advisories: Map<string, OsvVuln[]> | null = null;
  try {
    advisories = await queryOsv([...apps.values()].flatMap((app) => app.components));
  } catch (err) {
    errors.push(`OSV: ${errorText(err)}`);
  }

  return vercelSites.map((site) => {
    const candidates: AlertCandidate[] = [];
    const healthy = new Set<AlertSource>();

    const app = apps.get(site.id);
    if (bulletins) {
      // Without the app's lockfile nothing can be ruled out, so all apply.
      candidates.push(
        ...bulletins.filter(
          (bulletin) =>
            !app ||
            bulletinAppliesToApp(
              bulletinPackages.get(bulletin.advisoryId) ?? [],
              app.components,
            ),
        ),
      );
      healthy.add("vercel-bulletin");
    }

    if (app && advisories) {
      for (const component of app.components) {
        for (const vuln of advisories.get(`${component.slug}@${component.version}`) ?? []) {
          candidates.push(osvAlert(component, vuln));
        }
      }
      healthy.add("osv");
    }

    if (app && schedule) {
      const major = effectiveNodeMajor(app.project.nodeVersion, app.enginesNode, schedule);
      if (major != null) {
        candidates.push(...matchNodeLine(major, schedule));
        healthy.add("node");
      }
    }

    return { siteId: site.id, candidates, healthy, phpEolKnown: true };
  });
}

export async function runVulnerabilityScan(): Promise<VulnerabilityScanSummary> {
  const startedAt = new Date();
  const errors: string[] = [];

  const scans = [
    ...(await scanWordPressSites(errors)),
    ...(await scanVercelSites(errors)),
  ];

  let exploited = new Set<string>();
  try {
    exploited = await fetchKevCves();
  } catch (err) {
    errors.push(`CISA KEV: ${errorText(err)}`);
  }

  const countOpen = async () =>
    (
      await db
        .select({ count: sql<number>`count(*)::int` })
        .from(vulnerabilityAlerts)
        .where(OPEN_ALERT)
    )[0].count;
  const openBefore = await countOpen();

  for (const site of scans) {
    const alerts = applyKev(site.candidates, exploited);
    await upsertAlerts(site.siteId, alerts, startedAt);

    // Anything from a source that loaded fine for this site but wasn't seen
    // this run is fixed (updated or removed). A failed source resolves nothing.
    if (site.healthy.size === 0) continue;
    await db
      .update(vulnerabilityAlerts)
      .set({ resolvedAt: startedAt })
      .where(
        and(
          eq(vulnerabilityAlerts.siteId, site.siteId),
          isNull(vulnerabilityAlerts.resolvedAt),
          inArray(vulnerabilityAlerts.source, [...site.healthy]),
          lt(vulnerabilityAlerts.lastSeenAt, startedAt),
          site.phpEolKnown
            ? undefined
            : notLike(vulnerabilityAlerts.advisoryId, "php-eol-%"),
        ),
      );

    await db
      .update(sites)
      .set({ vulnerabilitiesCheckedAt: startedAt })
      .where(eq(sites.id, site.siteId));
  }

  const [{ count: newAlerts }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(vulnerabilityAlerts)
    .where(
      and(
        OPEN_ALERT,
        sql`${vulnerabilityAlerts.firstSeenAt} >= ${startedAt.toISOString()}`,
      ),
    );
  const openAlerts = await countOpen();

  let notified = 0;
  try {
    notified = await notifyPending();
  } catch (err) {
    errors.push(`Notifications: ${errorText(err)}`);
  }

  console.log(
    `[security] ${scans.length} site(s), ${openAlerts} open (was ${openBefore}), ${newAlerts} new, ${notified} notified`,
  );
  for (const error of errors) console.warn(`[security] ${error}`);

  const summary = {
    sitesChecked: scans.length,
    openAlerts,
    newAlerts,
    notified,
    errors,
  };
  lastScan = { at: startedAt, summary };
  return summary;
}
