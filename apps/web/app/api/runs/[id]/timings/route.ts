import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { pageTimings } from "@/lib/db/schema";
import {
  authErrorResponse,
  requireRunAccess,
  requireUserId,
} from "@/lib/auth/access";

/** Request waterfall and timing breakdown for each Lighthouse page of a run. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await requireUserId();
    const { id } = await params;
    await requireRunAccess(userId, id);

    const rows = await db
      .select({ url: pageTimings.url, data: pageTimings.data })
      .from(pageTimings)
      .where(eq(pageTimings.runId, id))
      .orderBy(asc(pageTimings.createdAt), asc(pageTimings.url));

    return NextResponse.json({ pages: rows });
  } catch (error) {
    return authErrorResponse(error);
  }
}
