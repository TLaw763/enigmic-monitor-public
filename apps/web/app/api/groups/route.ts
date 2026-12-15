import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { siteGroups } from "@/lib/db/schema";
import { siteGroupSchema } from "@/lib/types";
import { listTeamGroups } from "@/lib/groups";
import {
  authErrorResponse,
  requirePrimaryMembership,
  requireTeamOwner,
  requireUserId,
} from "@/lib/auth/access";

export async function GET() {
  try {
    const userId = await requireUserId();
    const membership = await requirePrimaryMembership(userId);
    return NextResponse.json(await listTeamGroups(membership.teamId));
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
    const membership = await requirePrimaryMembership(userId);
    await requireTeamOwner(userId, membership.teamId);

    const parsed = siteGroupSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 },
      );
    }

    const [group] = await db
      .insert(siteGroups)
      .values({
        teamId: membership.teamId,
        name: parsed.data.name,
        description: parsed.data.description || null,
      })
      .returning();

    return NextResponse.json(group, { status: 201 });
  } catch (error) {
    return authErrorResponse(error);
  }
}
