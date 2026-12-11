import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { teamInvites } from "@/lib/db/schema";
import {
  authErrorResponse,
  getPrimaryMembership,
  requireTeamOwner,
  requireUserId,
} from "@/lib/auth/access";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await requireUserId();
    const membership = await getPrimaryMembership(userId);
    if (!membership) {
      return NextResponse.json({ error: "No workspace" }, { status: 403 });
    }
    await requireTeamOwner(userId, membership.teamId);

    const { id } = await params;
    await db
      .delete(teamInvites)
      .where(
        and(eq(teamInvites.id, id), eq(teamInvites.teamId, membership.teamId)),
      );

    return NextResponse.json({ ok: true });
  } catch (error) {
    return authErrorResponse(error);
  }
}
