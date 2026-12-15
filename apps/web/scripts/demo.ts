/**
 * Admin CLI for the public demo instance (DEMO_MODE=true, its own database).
 * Run from apps/web of the demo checkout:
 *
 *   pnpm demo seed
 *   pnpm demo add-site --url https://example.com --name "Example" [--client "..."] [--group "..."] [--platform generic|wordpress|webflow|vercel]
 *   pnpm demo import --name "Site name in prod" [--client "Shown client name"] [--group "..."] [--runs 30]
 *        (reads SOURCE_DATABASE_URL, the production monitor database, read-only)
 *   pnpm demo list
 *   pnpm demo remove --name "Site name"
 *
 * See docs/DEPLOY-DEMO.md.
 */
import "../workers/load-env";

import postgres from "postgres";
import { and, eq } from "drizzle-orm";
import { db } from "../lib/db";
import {
  auditRuns,
  demoVisitorSites,
  findings,
  pageResults,
  pageTimings,
  siteGroups,
  sites,
  teamMembers,
  teams,
  uptimeChecks,
  users,
} from "../lib/db/schema";
import { DEFAULT_TEAM_ID } from "../lib/auth/constants";
import {
  assertDemoEnvironment,
  DEMO_VIEWER_EMAIL,
  DEMO_VIEWER_USER_ID,
  isDemoMode,
} from "../lib/demo/config";
import { normalizeAuditUrl } from "../lib/audit-insights";

type Args = Record<string, string>;

function parseArgs(argv: string[]): Args {
  const out: Args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith("--")) continue;
    out[key.slice(2)] = argv[i + 1] ?? "";
    i++;
  }
  return out;
}

function need(args: Args, key: string): string {
  const value = args[key]?.trim();
  if (!value) throw new Error(`--${key} is required`);
  return value;
}

/** Run meta keys that come from the private WordPress plugin (versions, plugin lists). */
const PRIVATE_META_KEYS = [
  "wordpress_inventory",
  "wordpress_plugin_meta",
  "wordpress_plugin_health",
  "wordpress_plugin_error",
];

/** Findings only the private WordPress plugin can produce (not visible from outside). */
const PRIVATE_FINDING = /^wp-(plugin-(inactive|outdated|duplicate-seo|unreachable)|core-outdated|php-|theme-outdated)/;

async function seed() {
  await db
    .insert(teams)
    .values({ id: DEFAULT_TEAM_ID, name: "Enigmic Monitor demo" })
    .onConflictDoNothing();
  await db
    .insert(users)
    .values({
      id: DEMO_VIEWER_USER_ID,
      email: DEMO_VIEWER_EMAIL,
      name: "Demo visitor",
      googleId: "demo-viewer-no-sign-in",
    })
    .onConflictDoNothing();
  await db
    .insert(teamMembers)
    .values({ teamId: DEFAULT_TEAM_ID, userId: DEMO_VIEWER_USER_ID, role: "member" })
    .onConflictDoNothing();
  console.log("Seeded the demo team and the read-only viewer.");
}

async function groupIdFor(name: string | undefined): Promise<string | null> {
  if (!name) return null;
  const existing = await db.query.siteGroups.findFirst({
    where: and(eq(siteGroups.teamId, DEFAULT_TEAM_ID), eq(siteGroups.name, name)),
  });
  if (existing) return existing.id;
  const [created] = await db
    .insert(siteGroups)
    .values({ teamId: DEFAULT_TEAM_ID, name })
    .returning();
  return created.id;
}

async function addSite(args: Args) {
  const url = new URL(need(args, "url"));
  const name = need(args, "name");
  const platform = (args.platform || "generic") as
    | "generic"
    | "wordpress"
    | "webflow"
    | "vercel";
  const [site] = await db
    .insert(sites)
    .values({
      teamId: DEFAULT_TEAM_ID,
      groupId: await groupIdFor(args.group),
      name,
      clientName: args.client || "Demo",
      baseUrl: normalizeAuditUrl(url.origin + url.pathname.replace(/\/$/, "")),
      platform,
      maxPages: 25,
      lighthousePages: 3,
      enabled: true,
    })
    .returning();
  const [run] = await db
    .insert(auditRuns)
    .values({ siteId: site.id, type: "audit", status: "pending" })
    .returning();
  const { enqueueAudit, enqueueUptime } = await import("../lib/queue");
  await enqueueAudit(site.id, run.id);
  await enqueueUptime(site.id);
  console.log(`Added ${name} (${site.baseUrl}); first audit and uptime check queued.`);
}

async function importSite(args: Args) {
  const sourceUrl = process.env.SOURCE_DATABASE_URL;
  if (!sourceUrl) throw new Error("Set SOURCE_DATABASE_URL to the production monitor database");
  if (sourceUrl === process.env.DATABASE_URL) {
    throw new Error("SOURCE_DATABASE_URL must be the production database, not the demo one");
  }
  const name = need(args, "name");
  const runLimit = Number(args.runs || 30);
  const src = postgres(sourceUrl, { max: 1, transform: postgres.camel });

  try {
    await src`SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY`;
    const [source] = await src`select * from sites where name = ${name}`;
    if (!source) throw new Error(`No site named "${name}" in the source database`);

    const runs = await src`
      select * from audit_runs
      where site_id = ${source.id} and type = 'audit' and status = 'completed'
      order by created_at desc limit ${runLimit}`;
    const runIds = runs.map((r) => r.id as string);
    const runFindings = runIds.length
      ? await src`select * from findings where run_id in ${src(runIds)}`
      : [];
    const runPages = runIds.length
      ? await src`select * from page_results where run_id in ${src(runIds)}`
      : [];
    const runTimings = runIds.length
      ? await src`select * from page_timings where run_id in ${src(runIds.slice(0, 10))}`
      : [];
    const oldest = runs.at(-1)?.createdAt ?? new Date();
    const checks = await src`
      select * from uptime_checks
      where site_id = ${source.id} and checked_at >= ${oldest}
      order by checked_at`;

    const keptFindings = runFindings.filter((f) => !PRIVATE_FINDING.test(String(f.code)));
    const groupId = await groupIdFor(args.group);

    await db.transaction(async (tx) => {
      await tx.delete(sites).where(eq(sites.id, source.id));
      await tx.insert(sites).values({
        id: source.id,
        teamId: DEFAULT_TEAM_ID,
        groupId,
        name: source.name,
        clientName: args.client || source.clientName,
        baseUrl: source.baseUrl,
        platform: source.platform,
        sitemapUrl: source.sitemapUrl,
        auditExcludePaths: source.auditExcludePaths,
        // Never copied: the WordPress plugin key and the Vercel project.
        wordpressAuditKey: null,
        vercelProject: null,
        maxPages: Math.min(Number(source.maxPages), 25),
        jsBudgetKb: source.jsBudgetKb,
        browserMode: false,
        lighthousePages: Math.min(Number(source.lighthousePages), 3),
        auditsEnabled: source.auditsEnabled,
        enabled: true,
        createdAt: source.createdAt,
      });
      for (const run of runs) {
        const meta = { ...(run.meta as Record<string, unknown> | null) };
        for (const key of PRIVATE_META_KEYS) delete meta[key];
        meta.wordpressPlugin = false;
        await tx.insert(auditRuns).values({
          id: run.id,
          siteId: source.id,
          type: "audit",
          status: "completed",
          discoveryMethod: run.discoveryMethod,
          pagesChecked: run.pagesChecked,
          blockerCount: run.blockerCount,
          highCount: run.highCount,
          mediumCount: run.mediumCount,
          meta,
          errorMessage: null,
          startedAt: run.startedAt,
          finishedAt: run.finishedAt,
          createdAt: run.createdAt,
        });
      }
      const chunk = <T,>(list: T[], size = 500) =>
        Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
          list.slice(i * size, i * size + size),
        );
      for (const part of chunk(keptFindings)) {
        await tx.insert(findings).values(
          part.map((f) => ({
            id: f.id,
            runId: f.runId,
            code: f.code,
            severity: f.severity,
            title: f.title,
            detail: f.detail,
            url: f.url,
            createdAt: f.createdAt,
          })),
        );
      }
      for (const part of chunk(runPages)) {
        await tx.insert(pageResults).values(
          part.map((p) => ({
            id: p.id,
            runId: p.runId,
            url: p.url,
            statusCode: p.statusCode,
            title: p.title,
            perfScore: p.perfScore,
            a11yScore: p.a11yScore,
            seoScore: p.seoScore,
            bestPracticesScore: p.bestPracticesScore,
            lcpMs: p.lcpMs,
            inpMs: p.inpMs,
            cls: p.cls,
            createdAt: p.createdAt,
          })),
        );
      }
      for (const part of chunk(runTimings, 20)) {
        await tx.insert(pageTimings).values(
          part.map((t) => ({
            id: t.id,
            runId: t.runId,
            url: t.url,
            data: t.data,
            createdAt: t.createdAt,
          })),
        );
      }
      const runIdSet = new Set(runIds);
      for (const part of chunk(checks)) {
        await tx.insert(uptimeChecks).values(
          part.map((c) => ({
            id: c.id,
            siteId: source.id,
            runId: c.runId && runIdSet.has(c.runId) ? c.runId : null,
            isUp: c.isUp,
            statusCode: c.statusCode,
            responseMs: c.responseMs,
            sslDaysLeft: c.sslDaysLeft,
            errorMessage: c.errorMessage,
            checkedAt: c.checkedAt,
          })),
        );
      }
    });

    console.log(
      `Imported ${source.name}: ${runs.length} audits, ${keptFindings.length} findings ` +
        `(${runFindings.length - keptFindings.length} plugin-only dropped), ` +
        `${runPages.length} Lighthouse pages, ${runTimings.length} waterfalls, ${checks.length} uptime checks.`,
    );
  } finally {
    await src.end();
  }
}

async function list() {
  const visitorIds = (
    await db.select({ id: demoVisitorSites.siteId }).from(demoVisitorSites)
  ).map((r) => r.id);
  const all = await db.query.sites.findMany({ with: { group: true } });
  for (const site of all) {
    const kind = visitorIds.includes(site.id) ? "visitor " : "showcase";
    console.log(`${kind}  ${site.name}  ${site.baseUrl}  [${site.group?.name ?? "Ungrouped"}]`);
  }
}

async function remove(args: Args) {
  const name = need(args, "name");
  const removed = await db
    .delete(sites)
    .where(and(eq(sites.teamId, DEFAULT_TEAM_ID), eq(sites.name, name)))
    .returning({ id: sites.id });
  console.log(removed.length ? `Removed ${name}.` : `No site named ${name}.`);
}

async function main() {
  if (!isDemoMode()) {
    throw new Error("Run this only in the demo checkout (DEMO_MODE=true in .env.local)");
  }
  assertDemoEnvironment();
  const [command, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  switch (command) {
    case "seed":
      return seed();
    case "add-site":
      return addSite(args);
    case "import":
      return importSite(args);
    case "list":
      return list();
    case "remove":
      return remove(args);
    default:
      console.log("Usage: pnpm demo seed | add-site | import | list | remove (see scripts/demo.ts)");
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });

