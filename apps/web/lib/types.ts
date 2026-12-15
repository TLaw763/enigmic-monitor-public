import { z } from "zod";
import type { PageTiming } from "./page-timing";

export const sitePlatformSchema = z.enum([
  "wordpress",
  "webflow",
  "vercel",
  "generic",
]);

export const createSiteSchema = z.object({
  name: z.string().min(1, "Site name is required"),
  clientName: z.string().min(1, "Client name is required"),
  baseUrl: z.string().url("Must be a valid URL"),
  stagingUrl: z.string().url().optional().or(z.literal("")),
  platform: sitePlatformSchema.default("generic"),
  sitemapUrl: z.string().url().optional().or(z.literal("")),
  auditExcludePaths: z.string().max(500).optional().or(z.literal("")),
  wordpressAuditKey: z.string().min(8).optional().or(z.literal("")),
  vercelProject: z.string().max(100).optional().or(z.literal("")),
  groupId: z.string().uuid("Unknown group").nullable().optional(),
  maxPages: z.coerce.number().int().min(1).max(500).default(50),
  jsBudgetKb: z.coerce.number().int().min(50).max(2000).default(300),
  browserMode: z.boolean().default(false),
  lighthousePages: z.coerce.number().int().min(1).max(20).default(5),
  auditCron: z.string().default("0 6 * * *"),
  auditsEnabled: z.boolean().default(true),
  uptimeCron: z.string().default("0 */6 * * *"),
  enabled: z.boolean().default(true),
});

export const updateSiteSchema = createSiteSchema.partial();

export const siteGroupSchema = z.object({
  name: z.string().trim().min(1, "Group name is required").max(80),
  description: z.string().trim().max(300).optional().or(z.literal("")),
});

export const updateSiteGroupSchema = siteGroupSchema.partial();

export type CreateSiteInput = z.infer<typeof createSiteSchema>;
export type UpdateSiteInput = z.infer<typeof updateSiteSchema>;

export interface AuditFinding {
  severity: "blocker" | "high" | "medium";
  code: string;
  title: string;
  detail: string;
  url: string;
}

export interface AuditReport {
  target: string;
  summary: Record<"blocker" | "high" | "medium", number>;
  meta: {
    pages_checked: number;
    discovery: string;
    scripts_checked: number;
    js_kb: number;
    browser: boolean;
    platform?: string;
    sitemap_url?: string;
    notes: string[];
    wordpress_plugin?: boolean;
    wordpress_plugin_meta?: Record<string, unknown>;
    [key: string]: unknown;
  };
  findings: AuditFinding[];
}

export interface LighthouseResult {
  url: string;
  perfScore: number;
  a11yScore: number;
  seoScore: number;
  bestPracticesScore: number;
  lcpMs: number;
  inpMs: number;
  cls: number;
  /** Request waterfall and timing breakdown; absent if the report had none. */
  timing?: PageTiming | null;
}

export interface UptimeResult {
  isUp: boolean;
  statusCode: number | null;
  responseMs: number | null;
  sslDaysLeft: number | null;
  errorMessage: string | null;
}

export type AuditPhase =
  | "queued"
  | "starting"
  | "discovering"
  | "checking"
  | "scripts"
  | "browser"
  | "links"
  | "lighthouse"
  | "saving";

export interface AuditRunProgress {
  phase: AuditPhase;
  message?: string;
  current?: number;
  total?: number;
  currentUrl?: string;
  lighthouseCurrent?: number;
  lighthouseTotal?: number;
  updatedAt?: string;
}

export interface AuditRunRecord {
  id: string;
  siteId: string;
  status: "pending" | "running" | "completed" | "failed";
  discoveryMethod: string | null;
  pagesChecked: number | null;
  blockerCount: number | null;
  highCount: number | null;
  mediumCount: number | null;
  meta: AuditRunProgress | Record<string, unknown> | null;
  errorMessage: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  findings?: Array<{
    id: string;
    code: string;
    severity: string;
    title: string;
    detail: string | null;
    url: string | null;
  }>;
  pageResults?: Array<{
    id: string;
    url: string;
    perfScore: number | null;
    a11yScore: number | null;
    seoScore: number | null;
    bestPracticesScore: number | null;
    lcpMs: number | null;
    inpMs: number | null;
    cls: number | null;
  }>;
}
