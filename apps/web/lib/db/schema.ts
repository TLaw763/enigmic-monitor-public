import {
  pgTable,
  uuid,
  text,
  timestamp,
  integer,
  boolean,
  jsonb,
  real,
  pgEnum,
  unique,
  index,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import type { PageTiming } from "../page-timing";

export const severityEnum = pgEnum("severity", ["blocker", "high", "medium"]);
export const runStatusEnum = pgEnum("run_status", [
  "pending",
  "running",
  "completed",
  "failed",
]);
export const runTypeEnum = pgEnum("run_type", ["audit", "uptime", "lighthouse"]);
export const sitePlatformEnum = pgEnum("site_platform", [
  "wordpress",
  "webflow",
  "vercel",
  "generic",
]);
export const teamRoleEnum = pgEnum("team_role", ["owner", "member"]);
export const alertSeverityEnum = pgEnum("alert_severity", [
  "critical",
  "high",
  "medium",
  "low",
]);

export const teams = pgTable("teams", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name"),
  image: text("image"),
  googleId: text("google_id").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const teamMembers = pgTable(
  "team_members",
  {
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: teamRoleEnum("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    pk: { columns: [table.teamId, table.userId] },
  }),
);

export const teamInvites = pgTable("team_invites", {
  id: uuid("id").defaultRandom().primaryKey(),
  teamId: uuid("team_id")
    .notNull()
    .references(() => teams.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  invitedByUserId: uuid("invited_by_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const siteGroups = pgTable("site_groups", {
  id: uuid("id").defaultRandom().primaryKey(),
  teamId: uuid("team_id")
    .notNull()
    .references(() => teams.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const sites = pgTable("sites", {
  id: uuid("id").defaultRandom().primaryKey(),
  teamId: uuid("team_id").references(() => teams.id, { onDelete: "cascade" }),
  groupId: uuid("group_id").references(() => siteGroups.id, {
    onDelete: "set null",
  }),
  name: text("name").notNull(),
  clientName: text("client_name").notNull(),
  baseUrl: text("base_url").notNull(),
  stagingUrl: text("staging_url"),
  platform: sitePlatformEnum("platform").notNull().default("generic"),
  sitemapUrl: text("sitemap_url"),
  auditExcludePaths: text("audit_exclude_paths"),
  wordpressAuditKey: text("wordpress_audit_key"),
  vercelProject: text("vercel_project"),
  maxPages: integer("max_pages").notNull().default(50),
  jsBudgetKb: integer("js_budget_kb").notNull().default(300),
  browserMode: boolean("browser_mode").notNull().default(false),
  lighthousePages: integer("lighthouse_pages").notNull().default(5),
  auditCron: text("audit_cron").notNull().default("0 6 * * *"),
  /** Off for sites with no HTML pages (APIs): no daily audit, uptime + vulnerability checks only. */
  auditsEnabled: boolean("audits_enabled").notNull().default(true),
  uptimeCron: text("uptime_cron").notNull().default("0 */6 * * *"),
  enabled: boolean("enabled").notNull().default(true),
  vulnerabilitiesCheckedAt: timestamp("vulnerabilities_checked_at", {
    withTimezone: true,
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const siteMembers = pgTable(
  "site_members",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    pk: { columns: [table.siteId, table.userId] },
  }),
);

/**
 * Demo mode only: a site a visitor added. The row ties it to their browser
 * session; the worker deletes the site (and with it every run) at expiresAt.
 * Sites without a row here are the demo's read-only showcase sites.
 */
export const demoVisitorSites = pgTable(
  "demo_visitor_sites",
  {
    siteId: uuid("site_id")
      .primaryKey()
      .references(() => sites.id, { onDelete: "cascade" }),
    sessionId: text("session_id").notNull(),
    ipHash: text("ip_hash"),
    auditsUsed: integer("audits_used").notNull().default(0),
    uptimeChecksUsed: integer("uptime_checks_used").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("demo_visitor_sites_session_idx").on(table.sessionId),
    index("demo_visitor_sites_expires_idx").on(table.expiresAt),
  ],
);

export const auditRuns = pgTable("audit_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  siteId: uuid("site_id")
    .notNull()
    .references(() => sites.id, { onDelete: "cascade" }),
  type: runTypeEnum("type").notNull().default("audit"),
  status: runStatusEnum("status").notNull().default("pending"),
  discoveryMethod: text("discovery_method"),
  pagesChecked: integer("pages_checked").default(0),
  blockerCount: integer("blocker_count").default(0),
  highCount: integer("high_count").default(0),
  mediumCount: integer("medium_count").default(0),
  meta: jsonb("meta").$type<Record<string, unknown>>(),
  errorMessage: text("error_message"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const pageResults = pgTable("page_results", {
  id: uuid("id").defaultRandom().primaryKey(),
  runId: uuid("run_id")
    .notNull()
    .references(() => auditRuns.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  statusCode: integer("status_code"),
  title: text("title"),
  perfScore: real("perf_score"),
  a11yScore: real("a11y_score"),
  seoScore: real("seo_score"),
  bestPracticesScore: real("best_practices_score"),
  lcpMs: real("lcp_ms"),
  inpMs: real("inp_ms"),
  cls: real("cls"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * Request waterfall and load-timing breakdown per Lighthouse page. Kept out of
 * page_results because it is large and only read when someone opens it; the
 * runner prunes it to each site's most recent audits.
 */
export const pageTimings = pgTable(
  "page_timings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    runId: uuid("run_id")
      .notNull()
      .references(() => auditRuns.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    data: jsonb("data").$type<PageTiming>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("page_timings_run_id_idx").on(table.runId)],
);

export const findings = pgTable("findings", {
  id: uuid("id").defaultRandom().primaryKey(),
  runId: uuid("run_id")
    .notNull()
    .references(() => auditRuns.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  severity: severityEnum("severity").notNull(),
  title: text("title").notNull(),
  detail: text("detail"),
  url: text("url"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const uptimeChecks = pgTable("uptime_checks", {
  id: uuid("id").defaultRandom().primaryKey(),
  siteId: uuid("site_id")
    .notNull()
    .references(() => sites.id, { onDelete: "cascade" }),
  runId: uuid("run_id").references(() => auditRuns.id, { onDelete: "set null" }),
  isUp: boolean("is_up").notNull(),
  statusCode: integer("status_code"),
  responseMs: integer("response_ms"),
  sslDaysLeft: integer("ssl_days_left"),
  errorMessage: text("error_message"),
  checkedAt: timestamp("checked_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// One row per (site, advisory, component). Rows stay after the component is
// patched or removed (resolvedAt set) so the history survives re-scans.
export const vulnerabilityAlerts = pgTable(
  "vulnerability_alerts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    advisoryId: text("advisory_id").notNull(),
    componentType: text("component_type").notNull(),
    componentSlug: text("component_slug").notNull(),
    componentName: text("component_name").notNull(),
    installedVersion: text("installed_version").notNull(),
    fixedVersion: text("fixed_version"),
    severity: alertSeverityEnum("severity").notNull(),
    cvssScore: real("cvss_score"),
    cve: text("cve"),
    title: text("title").notNull(),
    url: text("url"),
    activelyExploited: boolean("actively_exploited").notNull().default(false),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    // Reviewed and judged not applicable: hidden from open counts and
    // notifications, kept (and still re-scanned) so it can be restored.
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
    dismissedBy: uuid("dismissed_by").references(() => users.id, {
      onDelete: "set null",
    }),
    dismissNote: text("dismiss_note"),
  },
  (table) => ({
    siteAdvisoryComponent: unique("vulnerability_alerts_site_advisory_unique").on(
      table.siteId,
      table.source,
      table.advisoryId,
      table.componentSlug,
    ),
  }),
);

export const teamsRelations = relations(teams, ({ many }) => ({
  members: many(teamMembers),
  sites: many(sites),
  siteGroups: many(siteGroups),
  invites: many(teamInvites),
}));

export const siteGroupsRelations = relations(siteGroups, ({ one, many }) => ({
  team: one(teams, {
    fields: [siteGroups.teamId],
    references: [teams.id],
  }),
  sites: many(sites),
}));

export const usersRelations = relations(users, ({ many }) => ({
  teamMemberships: many(teamMembers),
  siteMemberships: many(siteMembers),
}));

export const teamMembersRelations = relations(teamMembers, ({ one }) => ({
  team: one(teams, {
    fields: [teamMembers.teamId],
    references: [teams.id],
  }),
  user: one(users, {
    fields: [teamMembers.userId],
    references: [users.id],
  }),
}));

export const teamInvitesRelations = relations(teamInvites, ({ one }) => ({
  team: one(teams, {
    fields: [teamInvites.teamId],
    references: [teams.id],
  }),
  invitedBy: one(users, {
    fields: [teamInvites.invitedByUserId],
    references: [users.id],
  }),
}));

export const siteMembersRelations = relations(siteMembers, ({ one }) => ({
  site: one(sites, {
    fields: [siteMembers.siteId],
    references: [sites.id],
  }),
  user: one(users, {
    fields: [siteMembers.userId],
    references: [users.id],
  }),
}));

export const sitesRelations = relations(sites, ({ one, many }) => ({
  team: one(teams, {
    fields: [sites.teamId],
    references: [teams.id],
  }),
  group: one(siteGroups, {
    fields: [sites.groupId],
    references: [siteGroups.id],
  }),
  auditRuns: many(auditRuns),
  uptimeChecks: many(uptimeChecks),
  members: many(siteMembers),
  vulnerabilityAlerts: many(vulnerabilityAlerts),
}));

export const vulnerabilityAlertsRelations = relations(
  vulnerabilityAlerts,
  ({ one }) => ({
    site: one(sites, {
      fields: [vulnerabilityAlerts.siteId],
      references: [sites.id],
    }),
  }),
);

export const auditRunsRelations = relations(auditRuns, ({ one, many }) => ({
  site: one(sites, {
    fields: [auditRuns.siteId],
    references: [sites.id],
  }),
  pageResults: many(pageResults),
  findings: many(findings),
}));

export const pageResultsRelations = relations(pageResults, ({ one }) => ({
  run: one(auditRuns, {
    fields: [pageResults.runId],
    references: [auditRuns.id],
  }),
}));

export const findingsRelations = relations(findings, ({ one }) => ({
  run: one(auditRuns, {
    fields: [findings.runId],
    references: [auditRuns.id],
  }),
}));

export const uptimeChecksRelations = relations(uptimeChecks, ({ one }) => ({
  site: one(sites, {
    fields: [uptimeChecks.siteId],
    references: [sites.id],
  }),
}));

export type Team = typeof teams.$inferSelect;
export type User = typeof users.$inferSelect;
export type TeamMember = typeof teamMembers.$inferSelect;
export type TeamInvite = typeof teamInvites.$inferSelect;
export type SiteMember = typeof siteMembers.$inferSelect;
export type SiteGroup = typeof siteGroups.$inferSelect;
export type Site = typeof sites.$inferSelect;
export type NewSite = typeof sites.$inferInsert;
export type AuditRun = typeof auditRuns.$inferSelect;
export type Finding = typeof findings.$inferSelect;
export type PageResult = typeof pageResults.$inferSelect;
export type PageTimingRow = typeof pageTimings.$inferSelect;
export type UptimeCheck = typeof uptimeChecks.$inferSelect;
export type DemoVisitorSite = typeof demoVisitorSites.$inferSelect;
export type VulnerabilityAlert = typeof vulnerabilityAlerts.$inferSelect;
export type NewVulnerabilityAlert = typeof vulnerabilityAlerts.$inferInsert;
