import { NextResponse } from "next/server";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/lib/db";
import { teamInvites, teams } from "@/lib/db/schema";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const invite = await db.query.teamInvites.findFirst({
    where: and(
      eq(teamInvites.token, token),
      gt(teamInvites.expiresAt, new Date()),
    ),
  });

  if (!invite) {
    return NextResponse.json(
      { error: "Invite not found or expired" },
      { status: 404 },
    );
  }

  const team = await db.query.teams.findFirst({
    where: eq(teams.id, invite.teamId),
  });

  return NextResponse.json({
    email: invite.email,
    teamName: team?.name ?? "Workspace",
    expiresAt: invite.expiresAt,
  });
}
