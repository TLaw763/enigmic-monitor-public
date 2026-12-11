import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { siteMembers, teamMembers } from "@/lib/db/schema";
import {
  authErrorResponse,
  getPrimaryMembership,
  requireTeamOwner,
  requireUserId,
  setMemberSiteAccess,
} from "@/lib/auth/access";

const patchSchema = z.object({
  siteIds: z.array(z.string().uuid()),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ userId: string }> },
) {
  try {
    const ownerId = await requireUserId();
    const membership = await getPrimaryMembership(ownerId);
    if (!membership) {
      return NextResponse.json({ error: "No workspace" }, { status: 403 });
    }
    await requireTeamOwner(ownerId, membership.teamId);

    const { userId: memberUserId } = await params;
    const target = await db.query.teamMembers.findFirst({
      where: and(
        eq(teamMembers.teamId, membership.teamId),
        eq(teamMembers.userId, memberUserId),
      ),
    });

    if (!target) {
      return NextResponse.json({ error: "Member not found" }, { status: 404 });
    }
    if (target.role === "owner") {
      return NextResponse.json(
        { error: "Cannot change site access for workspace owner" },
        { status: 400 },
      );
    }

    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid siteIds" }, { status: 400 });
    }

    await setMemberSiteAccess(
      membership.teamId,
      memberUserId,
      parsed.data.siteIds,
    );

    return NextResponse.json({ ok: true, siteIds: parsed.data.siteIds });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ userId: string }> },
) {
  try {
    const ownerId = await requireUserId();
    const membership = await getPrimaryMembership(ownerId);
    if (!membership) {
      return NextResponse.json({ error: "No workspace" }, { status: 403 });
    }
    await requireTeamOwner(ownerId, membership.teamId);

    const { userId: memberUserId } = await params;
    if (memberUserId === ownerId) {
      return NextResponse.json(
        { error: "You cannot remove yourself as owner" },
        { status: 400 },
      );
    }

    const target = await db.query.teamMembers.findFirst({
      where: and(
        eq(teamMembers.teamId, membership.teamId),
        eq(teamMembers.userId, memberUserId),
      ),
    });
    if (!target) {
      return NextResponse.json({ error: "Member not found" }, { status: 404 });
    }
    if (target.role === "owner") {
      return NextResponse.json(
        { error: "Cannot remove workspace owner" },
        { status: 400 },
      );
    }

    await db.delete(siteMembers).where(eq(siteMembers.userId, memberUserId));
    await db
      .delete(teamMembers)
      .where(
        and(
          eq(teamMembers.teamId, membership.teamId),
          eq(teamMembers.userId, memberUserId),
        ),
      );

    return NextResponse.json({ ok: true });
  } catch (error) {
    return authErrorResponse(error);
  }
}
