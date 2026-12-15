import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { teamInvites } from "@/lib/db/schema";
import {
  authErrorResponse,
  getPrimaryMembership,
  requireTeamOwner,
  requireUserId,
} from "@/lib/auth/access";

const bodySchema = z.object({
  email: z.string().email(),
});

export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
    const membership = await getPrimaryMembership(userId);
    if (!membership) {
      return NextResponse.json({ error: "No workspace" }, { status: 403 });
    }
    await requireTeamOwner(userId, membership.teamId);

    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Valid email required" },
        { status: 400 },
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const token = randomBytes(24).toString("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const [invite] = await db
      .insert(teamInvites)
      .values({
        teamId: membership.teamId,
        email,
        invitedByUserId: userId,
        token,
        expiresAt,
      })
      .returning();

    const base =
      process.env.AUTH_URL?.replace(/\/$/, "") ??
      process.env.NEXTAUTH_URL?.replace(/\/$/, "") ??
      "";
    const invitePath = `/invite/${invite.token}`;
    const inviteUrl = base ? `${base}${invitePath}` : invitePath;

    return NextResponse.json({
      invite: {
        id: invite.id,
        email: invite.email,
        expiresAt: invite.expiresAt,
        inviteUrl,
      },
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}
