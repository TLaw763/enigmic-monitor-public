import { eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditRuns } from "@/lib/db/schema";
import {
  isStaleAuditRun,
  STALE_AUDIT_RUN_MESSAGE,
} from "@/lib/stale-audit-runs";

/** Mark orphaned runs failed. Call when workers start (and optionally before new audits). */
export async function markStaleAuditRuns(): Promise<number> {
  const candidates = await db.query.auditRuns.findMany({
    where: inArray(auditRuns.status, ["pending", "running"]),
    columns: {
      id: true,
      status: true,
      createdAt: true,
      startedAt: true,
      meta: true,
    },
  });

  const staleIds = candidates
    .filter((run) => isStaleAuditRun(run))
    .map((run) => run.id);

  if (staleIds.length === 0) return 0;

  for (const id of staleIds) {
    const run = candidates.find((candidate) => candidate.id === id);
    const existing =
      run?.meta && typeof run.meta === "object" && !Array.isArray(run.meta)
        ? (run.meta as Record<string, unknown>)
        : {};

    await db
      .update(auditRuns)
      .set({
        status: "failed",
        errorMessage: STALE_AUDIT_RUN_MESSAGE,
        finishedAt: new Date(),
        meta: {
          ...existing,
          phase: "failed",
          message: STALE_AUDIT_RUN_MESSAGE,
          stale: true,
          updatedAt: new Date().toISOString(),
        },
      })
      .where(eq(auditRuns.id, id));
  }

  return staleIds.length;
}
