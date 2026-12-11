/** Queued but never picked up (worker down / Redis cleared). */
export const STALE_PENDING_MS = 30 * 60 * 1000;

/** Started but worker died or audit hung. */
export const STALE_RUNNING_MS = 45 * 60 * 1000;

export const STALE_AUDIT_RUN_MESSAGE =
  "Audit did not finish (worker stopped or job was lost). Start a new audit.";

function metaRecord(meta: unknown): Record<string, unknown> | null {
  if (meta && typeof meta === "object" && !Array.isArray(meta)) {
    return meta as Record<string, unknown>;
  }
  return null;
}

function runUpdatedAt(run: {
  meta?: unknown;
  startedAt?: Date | null;
  createdAt: Date;
}): number {
  const meta = metaRecord(run.meta);
  if (meta && typeof meta.updatedAt === "string") {
    const parsed = Date.parse(meta.updatedAt);
    if (!Number.isNaN(parsed)) return parsed;
  }
  if (run.startedAt) return run.startedAt.getTime();
  return run.createdAt.getTime();
}

export function isStaleAuditRun(run: {
  status: string;
  createdAt: Date | string;
  startedAt?: Date | string | null;
  meta?: unknown;
}): boolean {
  if (run.status !== "pending" && run.status !== "running") return false;

  const createdAt =
    run.createdAt instanceof Date
      ? run.createdAt.getTime()
      : Date.parse(String(run.createdAt));
  const startedAt =
    run.startedAt == null
      ? null
      : run.startedAt instanceof Date
        ? run.startedAt.getTime()
        : Date.parse(String(run.startedAt));

  const now = Date.now();

  if (run.status === "pending") {
    return now - createdAt > STALE_PENDING_MS;
  }

  const lastActivity = runUpdatedAt({
    meta: run.meta,
    startedAt:
      startedAt != null && !Number.isNaN(startedAt)
        ? new Date(startedAt)
        : null,
    createdAt: new Date(createdAt),
  });

  return now - lastActivity > STALE_RUNNING_MS;
}

export function isInProgressAuditRun(run: {
  status: string;
  createdAt: Date | string;
  startedAt?: Date | string | null;
  meta?: unknown;
}): boolean {
  return (
    (run.status === "pending" || run.status === "running") &&
    !isStaleAuditRun(run)
  );
}
