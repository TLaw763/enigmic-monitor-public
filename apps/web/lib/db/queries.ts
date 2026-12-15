import { eq, desc, and, gte } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditRuns, uptimeChecks } from "@/lib/db/schema";

export async function getRunDiff(runId: string, previousRunId: string) {
  const [current, previous] = await Promise.all([
    db.query.auditRuns.findFirst({
      where: eq(auditRuns.id, runId),
      with: { findings: true },
    }),
    db.query.auditRuns.findFirst({
      where: eq(auditRuns.id, previousRunId),
      with: { findings: true },
    }),
  ]);

  if (!current || !previous) return null;

  const currentCodes = new Set(
    current.findings.map((f) => `${f.code}:${f.url ?? ""}`),
  );
  const previousCodes = new Set(
    previous.findings.map((f) => `${f.code}:${f.url ?? ""}`),
  );

  const newFindings = current.findings.filter(
    (f) => !previousCodes.has(`${f.code}:${f.url ?? ""}`),
  );
  const resolvedFindings = previous.findings.filter(
    (f) => !currentCodes.has(`${f.code}:${f.url ?? ""}`),
  );

  return { newFindings, resolvedFindings, current, previous };
}

export async function getRecentUptime(siteId: string, days = 7) {
  const since = new Date();
  since.setDate(since.getDate() - days);

  return db.query.uptimeChecks.findMany({
    where: and(
      eq(uptimeChecks.siteId, siteId),
      gte(uptimeChecks.checkedAt, since),
    ),
    orderBy: [desc(uptimeChecks.checkedAt)],
  });
}
