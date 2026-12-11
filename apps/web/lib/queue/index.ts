import { Queue, Worker, type Job } from "bullmq";
import IORedis from "ioredis";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { sites, auditRuns } from "@/lib/db/schema";
import { markStaleAuditRuns } from "@/lib/stale-audit-runs.server";
import { executeAuditRun, executeUptimeCheck } from "@/lib/workers/runner";
import { runVulnerabilityScan } from "@/lib/security/scan";

const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";

let connection: IORedis | null = null;

function getConnection(): IORedis {
  if (!connection) {
    connection = new IORedis(REDIS_URL, { maxRetriesPerRequest: null });
  }
  return connection;
}

export const auditQueue = new Queue("audit", {
  connection: getConnection(),
});

export const uptimeQueue = new Queue("uptime", {
  connection: getConnection(),
});

export const securityQueue = new Queue("security", {
  connection: getConnection(),
});

export async function enqueueAudit(siteId: string, runId: string) {
  return auditQueue.add(
    "audit",
    { siteId, runId },
    { attempts: 2, backoff: { type: "exponential", delay: 5000 } },
  );
}

export async function enqueueUptime(siteId: string, runId?: string) {
  return uptimeQueue.add(
    "uptime",
    { siteId, runId },
    { attempts: 2, backoff: { type: "exponential", delay: 3000 } },
  );
}

// One scan covers every site; the fixed jobId stops duplicates piling up
// while one is queued or running.
export async function enqueueVulnerabilityScan() {
  return securityQueue.add(
    "scan",
    {},
    {
      jobId: "vulnerability-scan",
      attempts: 2,
      backoff: { type: "exponential", delay: 60_000 },
      removeOnComplete: true,
      removeOnFail: true,
    },
  );
}

export function startWorkers() {
  markStaleAuditRuns()
    .then((count) => {
      if (count > 0) {
        console.log(`Marked ${count} stale audit run(s) as failed`);
      }
    })
    .catch((err) => {
      console.error("Failed to reconcile stale audit runs:", err);
    });

  const auditWorker = new Worker(
    "audit",
    async (job: Job<{ siteId: string; runId: string }>) => {
      await executeAuditRun(job.data.siteId, job.data.runId);
    },
    { connection: getConnection(), concurrency: 2 },
  );

  const uptimeWorker = new Worker(
    "uptime",
    async (job: Job<{ siteId: string; runId?: string }>) => {
      await executeUptimeCheck(job.data.siteId, job.data.runId);
    },
    { connection: getConnection(), concurrency: 5 },
  );

  const securityWorker = new Worker(
    "security",
    async () => runVulnerabilityScan(),
    { connection: getConnection(), concurrency: 1 },
  );

  auditWorker.on("failed", (job, err) => {
    console.error(`Audit job ${job?.id} failed:`, err.message);
  });

  uptimeWorker.on("failed", (job, err) => {
    console.error(`Uptime job ${job?.id} failed:`, err.message);
  });

  securityWorker.on("failed", (job, err) => {
    console.error(`Security scan job ${job?.id} failed:`, err.message);
  });

  console.log("Workers started: audit, uptime, security");
  return { auditWorker, uptimeWorker, securityWorker };
}

export async function scheduleAllSites() {
  const allSites = await db.query.sites.findMany({
    where: eq(sites.enabled, true),
  });

  // Sites with audits off (APIs without HTML pages) still get their uptime check.
  const auditSites = allSites.filter((site) => site.auditsEnabled);
  for (const site of auditSites) {
    const [auditRun] = await db
      .insert(auditRuns)
      .values({ siteId: site.id, type: "audit", status: "pending" })
      .returning();

    await enqueueAudit(site.id, auditRun.id);
  }
  for (const site of allSites) {
    await enqueueUptime(site.id);
  }

  return auditSites.length;
}

export async function scheduleUptimeForAll() {
  const allSites = await db.query.sites.findMany({
    where: eq(sites.enabled, true),
  });

  for (const site of allSites) {
    await enqueueUptime(site.id);
  }

  return allSites.length;
}
