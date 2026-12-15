import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { sites } from "@/lib/db/schema";
import { enqueueUptime } from "@/lib/queue";
import { executeUptimeCheck } from "@/lib/workers/runner";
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
    const demoBlocked = await demoRunGuard(id, "uptime");
    if (demoBlocked) return demoBlocked;

    const site = await db.query.sites.findFirst({
      where: eq(sites.id, id),
    });

    if (!site) {
      return NextResponse.json({ error: "Site not found" }, { status: 404 });
    }

    try {
      await enqueueUptime(id);
    } catch {
      const result = await executeUptimeCheck(id);
      return NextResponse.json(result);
    }

    return NextResponse.json({ queued: true }, { status: 202 });
  } catch (error) {
    return authErrorResponse(error);
  }
}
