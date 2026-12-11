import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { sites, teamInvites, teamMembers, teams } from "@/lib/db/schema";
import {
  authErrorResponse,
  getMemberSiteIds,
  getPrimaryMembership,
  isTeamOwner,
  requireUserId,
} from "@/lib/auth/access";

export async function GET() {
  try {
    const userId = await requireUserId();
    const membership = await getPrimaryMembership(userId);
    if (!membership) {
      return NextResponse.json(
        { error: "No workspace. Ask your team lead for an invite." },
        { status: 403 },
      );
    }

    const team = await db.query.teams.findFirst({
      where: eq(teams.id, membership.teamId),
    });

    const memberRows = await db.query.teamMembers.findMany({
      where: eq(teamMembers.teamId, membership.teamId),
      with: { user: true },
    });

    const invites = await db.query.teamInvites.findMany({
      where: eq(teamInvites.teamId, membership.teamId),
    });

    const teamSites = await db.query.sites.findMany({
      where: eq(sites.teamId, membership.teamId),
      columns: { id: true, name: true, clientName: true },
    });

    const memberPayload = await Promise.all(
      memberRows.map(async (m) => ({
        userId: m.userId,
        role: m.role,
        email: m.user.email,
        name: m.user.name,
        image: m.user.image,
        siteIds:
          m.role === "owner"
            ? teamSites.map((s) => s.id)
            : await getMemberSiteIds(m.userId),
      })),
    );

    return NextResponse.json({
      team: team ?? { id: membership.teamId, name: "Workspace" },
      currentUser: {
        id: userId,
        isOwner: await isTeamOwner(userId, membership.teamId),
        role: membership.role,
      },
      members: memberPayload,
      invites: invites.map((i) => ({
        id: i.id,
        email: i.email,
        expiresAt: i.expiresAt,
      })),
      sites: teamSites,
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}
