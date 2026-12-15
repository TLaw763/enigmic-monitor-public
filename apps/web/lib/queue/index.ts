import { Queue, Worker, type Job } from "bullmq";
import IORedis from "ioredis";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { sites, auditRuns } from "@/lib/db/schema";
import { markStaleAuditRuns } from "@/lib/stale-audit-runs.server";
import { executeAuditRun, executeUptimeCheck } from "@/lib/workers/runner";
import { runVulnerabilityScan } from "@/lib/security/scan";
import { isDemoMode } from "@/lib/demo/config";

let connection: IORedis | null = null;

/**
 * Read REDIS_URL on first use, not at import: the worker loads .env.local
 * itself, and a module-level read could run before that and fall back to
 * db 0 (which is production's when a demo worker shares the Redis server).
 */
function getConnection(): IORedis {
  if (!connection) {
    connection = new IORedis(
      process.env.REDIS_URL ?? "redis://localhost:6379",
      { maxRetriesPerRequest: null },
    );
    if (isDemoMode() && !(connection.options.db && connection.options.db >= 1)) {
      throw new Error("DEMO_MODE must not use Redis db 0 (production's queues)");
    }
  }
  return connection;
}

const queues = new Map<string, Queue>();

function getQueue(name: "audit" | "uptime" | "security"): Queue {
  let queue = queues.get(name);
  if (!queue) {
    queue = new Queue(name, { connection: getConnection() });
    queues.set(name, queue);
  }
  return queue;
}

export async function enqueueAudit(siteId: string, runId: string) {
  return getQueue("audit").add(
    "audit",
    { siteId, runId },
    { attempts: 2, backoff: { type: "exponential", delay: 5000 } },
  );
}

export async function enqueueUptime(siteId: string, runId?: string) {
  return getQueue("uptime").add(
    "uptime",
    { siteId, runId },
    { attempts: 2, backoff: { type: "exponential", delay: 3000 } },
  );
}

// One scan covers every site; the fixed jobId stops duplicates piling up
// while one is queued or running.
export async function enqueueVulnerabilityScan() {
  return getQueue("security").add(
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

export function startWorkers({ security = true }: { security?: boolean } = {}) {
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

  const securityWorker = security
    ? new Worker("security", async () => runVulnerabilityScan(), {
        connection: getConnection(),
        concurrency: 1,
      })
    : null;

  auditWorker.on("failed", (job, err) => {
    console.error(`Audit job ${job?.id} failed:`, err.message);
  });

  uptimeWorker.on("failed", (job, err) => {
    console.error(`Uptime job ${job?.id} failed:`, err.message);
  });

  securityWorker?.on("failed", (job, err) => {
    console.error(`Security scan job ${job?.id} failed:`, err.message);
  });

  console.log(
    `Workers started: audit, uptime${securityWorker ? ", security" : ""}`,
  );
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
