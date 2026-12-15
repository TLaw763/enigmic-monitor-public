import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditRuns } from "@/lib/db/schema";
import {
  authErrorResponse,
  requireRunAccess,
  requireUserId,
} from "@/lib/auth/access";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await requireUserId();
    const { id } = await params;
    await requireRunAccess(userId, id);

    const run = await db.query.auditRuns.findFirst({
      where: eq(auditRuns.id, id),
      with: { findings: true, pageResults: true },
    });

    if (!run) {
      return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }

    return NextResponse.json(run);
  } catch (error) {
    return authErrorResponse(error);
  }
}
