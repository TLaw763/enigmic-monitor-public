import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { siteGroups } from "@/lib/db/schema";
import { updateSiteGroupSchema } from "@/lib/types";
import { findTeamGroup } from "@/lib/groups";
import {
  authErrorResponse,
  requirePrimaryMembership,
  requireTeamOwner,
  requireUserId,
} from "@/lib/auth/access";

async function requireOwnedGroup(id: string) {
  const userId = await requireUserId();
  const membership = await requirePrimaryMembership(userId);
  await requireTeamOwner(userId, membership.teamId);
  return findTeamGroup(membership.teamId, id);
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const group = await requireOwnedGroup(id);
    if (!group) {
      return NextResponse.json({ error: "Group not found" }, { status: 404 });
    }

    const parsed = updateSiteGroupSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 },
      );
    }

    const { name, description } = parsed.data;
    const [updated] = await db
      .update(siteGroups)
      .set({
        name,
        description:
          description !== undefined ? description || null : undefined,
        updatedAt: new Date(),
      })
      .where(eq(siteGroups.id, group.id))
      .returning();

    return NextResponse.json(updated);
  } catch (error) {
    return authErrorResponse(error);
  }
}

/** Deletes the group only; its sites become ungrouped (FK `on delete set null`). */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const group = await requireOwnedGroup(id);
    if (!group) {
      return NextResponse.json({ error: "Group not found" }, { status: 404 });
    }

    await db.delete(siteGroups).where(eq(siteGroups.id, group.id));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return authErrorResponse(error);
  }
}
