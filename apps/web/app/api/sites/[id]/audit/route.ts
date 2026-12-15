import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { sites, auditRuns } from "@/lib/db/schema";
import { markStaleAuditRuns } from "@/lib/stale-audit-runs.server";
import { enqueueAudit } from "@/lib/queue";
import { executeAuditRun } from "@/lib/workers/runner";
import {
  authErrorResponse,
  requireSiteAccess,
  requireUserId,
} from "@/lib/auth/access";
import { demoRunGuard } from "@/lib/demo/guards";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await requireUserId();
    const { id } = await params;
    await requireSiteAccess(userId, id);
    const demoBlocked = await demoRunGuard(id, "audit");
    if (demoBlocked) return demoBlocked;

    const site = await db.query.sites.findFirst({
      where: eq(sites.id, id),
    });

    if (!site) {
      return NextResponse.json({ error: "Site not found" }, { status: 404 });
    }

    await markStaleAuditRuns();

    const [run] = await db
      .insert(auditRuns)
      .values({ siteId: id, type: "audit", status: "pending" })
      .returning();

    try {
      await enqueueAudit(id, run.id);
    } catch {
      executeAuditRun(id, run.id).catch(console.error);
    }

    return NextResponse.json(run, { status: 202 });
  } catch (error) {
    return authErrorResponse(error);
  }
}
