import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

import cron from "node-cron";
import {
  startWorkers,
  scheduleUptimeForAll,
  scheduleAllSites,
  enqueueVulnerabilityScan,
} from "../lib/queue";
import { sendHeartbeat } from "../lib/security/scan";

console.log("Starting Enigmic Monitor workers...");

startWorkers();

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

console.log(
  "Cron schedules registered: uptime every 6h, audits daily 6am, vulnerability scan hourly at :15, heartbeat daily 8:30am",
);

process.on("SIGINT", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));
