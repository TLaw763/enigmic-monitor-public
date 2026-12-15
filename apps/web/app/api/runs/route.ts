import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditRuns } from "@/lib/db/schema";
import { getRunDiff } from "@/lib/db/queries";
import {
  authErrorResponse,
  requireRunAccess,
  requireSiteAccess,
  requireUserId,
} from "@/lib/auth/access";

export async function GET(request: Request) {
  try {
    const userId = await requireUserId();
    const { searchParams } = new URL(request.url);
    const siteId = searchParams.get("siteId");

    if (!siteId) {
      return NextResponse.json({ error: "siteId required" }, { status: 400 });
    }

    await requireSiteAccess(userId, siteId);

    const runs = await db.query.auditRuns.findMany({
      where: eq(auditRuns.siteId, siteId),
      orderBy: [desc(auditRuns.createdAt)],
      limit: 20,
      with: { findings: true, pageResults: true },
    });

    return NextResponse.json(runs);
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
    const body = await request.json();
    const { runId, previousRunId } = body;

    if (!runId || !previousRunId) {
      return NextResponse.json(
        { error: "runId and previousRunId required" },
        { status: 400 },
      );
    }

    await requireRunAccess(userId, runId);
    await requireRunAccess(userId, previousRunId);

    const diff = await getRunDiff(runId, previousRunId);
    if (!diff) {
      return NextResponse.json({ error: "Runs not found" }, { status: 404 });
    }

    return NextResponse.json(diff);
  } catch (error) {
    return authErrorResponse(error);
  }
}
