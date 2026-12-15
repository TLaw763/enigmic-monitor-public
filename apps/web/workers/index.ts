import "./load-env";

import cron from "node-cron";
import {
  startWorkers,
  scheduleUptimeForAll,
  scheduleAllSites,
  enqueueVulnerabilityScan,
} from "../lib/queue";
import { sendHeartbeat } from "../lib/security/scan";
import { assertDemoEnvironment, isDemoMode } from "../lib/demo/config";
import { purgeExpiredVisitorSites } from "../lib/demo/purge";

const demo = isDemoMode();
assertDemoEnvironment();

console.log(`Starting Enigmic Monitor workers${demo ? " (public demo)" : ""}...`);

startWorkers({ security: !demo });

if (demo) {
  // Visitor sites live 2 hours; delete them (and every run) when they expire.
  cron.schedule("*/10 * * * *", async () => {
    try {
      const count = await purgeExpiredVisitorSites();
      if (count > 0) console.log(`[demo] Removed ${count} expired visitor site(s)`);
    } catch (err) {
      console.error("[demo] Visitor site purge failed:", err);
    }
  });
}

// Every 6 hours: uptime checks for all enabled sites
cron.schedule("0 */6 * * *", async () => {
  console.log("[cron] Running scheduled uptime checks...");
  try {
    const count = await scheduleUptimeForAll();
    console.log(`[cron] Queued uptime checks for ${count} sites`);
  } catch (err) {
    console.error("[cron] Uptime scheduling failed:", err);
  }
});

// Daily 6am (server time): full audits for all enabled sites, so trend
// charts get one point a day. ~3 min per site at concurrency 2, done before
// the 7:15 vulnerability scan reads the new inventories.
cron.schedule("0 6 * * *", async () => {
  console.log("[cron] Running scheduled daily audits...");
  try {
    const count = await scheduleAllSites();
    console.log(`[cron] Queued audits for ${count} sites`);
  } catch (err) {
    console.error("[cron] Audit scheduling failed:", err);
  }
});

// The demo has no advisories or alert channels: skip the scan and heartbeat.
if (!demo) {
  // Hourly at :15: match installed versions against new advisories, so an
  // urgent one reaches the phone within the hour. Only new alerts notify; the
  // Wordfence feed is cached for 6h. 7:15 still follows the 6am audits.
  cron.schedule("15 * * * *", async () => {
    console.log("[cron] Queueing vulnerability scan...");
    try {
      await enqueueVulnerabilityScan();
    } catch (err) {
      console.error("[cron] Vulnerability scan scheduling failed:", err);
    }
  });

  // Daily 8:30am: quiet check-in; loud when scans stopped or had errors.
  cron.schedule("30 8 * * *", async () => {
    try {
      await sendHeartbeat();
    } catch (err) {
      console.error("[cron] Heartbeat failed:", err);
    }
  });
}

console.log(
  demo
    ? "Cron schedules registered: uptime every 6h, audits daily 6am, visitor-site purge every 10 min"
    : "Cron schedules registered: uptime every 6h, audits daily 6am, vulnerability scan hourly at :15, heartbeat daily 8:30am",
);

process.on("SIGINT", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));
