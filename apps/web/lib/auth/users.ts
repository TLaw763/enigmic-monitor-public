import { cookies } from "next/headers";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  teamInvites,
  teamMembers,
  teams,
  users,
  type User,
} from "@/lib/db/schema";
import { DEFAULT_TEAM_ID, WORKSPACE_INVITE_COOKIE } from "@/lib/auth/constants";

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function upsertGoogleUser(input: {
  email: string;
  name?: string | null;
  image?: string | null;
  googleId: string;
}): Promise<User> {
  const email = normalizeEmail(input.email);
  const existing = await db.query.users.findFirst({
    where: eq(users.email, email),
  });

  if (existing) {
    const [updated] = await db
      .update(users)
      .set({
        name: input.name ?? existing.name,
        image: input.image ?? existing.image,
        googleId: input.googleId,
      })
      .where(eq(users.id, existing.id))
      .returning();
    return updated;
  }

  const [created] = await db
    .insert(users)
    .values({
      email,
      name: input.name ?? null,
      image: input.image ?? null,
      googleId: input.googleId,
    })
    .returning();
  return created;
}

async function ensureDefaultTeamExists(): Promise<void> {
  const team = await db.query.teams.findFirst({
    where: eq(teams.id, DEFAULT_TEAM_ID),
  });
  if (!team) {
    await db.insert(teams).values({
      id: DEFAULT_TEAM_ID,
      name: "Default workspace",
    });
  }
}

function parseBootstrapOwnerEmails(): Set<string> {
  const raw = process.env.AUTH_BOOTSTRAP_OWNER_EMAIL?.trim();
  if (!raw) return new Set();
  return new Set(
    raw
      .split(/[,;\s]+/)
      .map((e) => normalizeEmail(e))
      .filter(Boolean),
  );
}

export async function tryAssignBootstrapOwner(user: User): Promise<void> {
  const allowed = parseBootstrapOwnerEmails();
  if (allowed.size === 0) return;
  if (!allowed.has(normalizeEmail(user.email))) return;

  await ensureDefaultTeamExists();

  const existing = await db.query.teamMembers.findFirst({
    where: and(
      eq(teamMembers.teamId, DEFAULT_TEAM_ID),
      eq(teamMembers.userId, user.id),
    ),
  });
  if (existing) return;

  await db.insert(teamMembers).values({
    teamId: DEFAULT_TEAM_ID,
    userId: user.id,
    role: "owner",
  });
}

export async function tryAcceptWorkspaceInvite(user: User): Promise<void> {
  const jar = await cookies();
  const token = jar.get(WORKSPACE_INVITE_COOKIE)?.value?.trim();
  if (!token) return;

  const invite = await db.query.teamInvites.findFirst({
    where: and(
      eq(teamInvites.token, token),
      gt(teamInvites.expiresAt, new Date()),
    ),
  });

  jar.delete(WORKSPACE_INVITE_COOKIE);

  if (!invite) return;
  if (normalizeEmail(invite.email) !== normalizeEmail(user.email)) return;

  const existingMember = await db.query.teamMembers.findFirst({
    where: and(
      eq(teamMembers.teamId, invite.teamId),
      eq(teamMembers.userId, user.id),
    ),
  });

  if (!existingMember) {
    await db.insert(teamMembers).values({
      teamId: invite.teamId,
      userId: user.id,
      role: "member",
    });
  }

  await db.delete(teamInvites).where(eq(teamInvites.id, invite.id));
}

export async function runPostLoginHooks(user: User): Promise<void> {
  await tryAssignBootstrapOwner(user);
  await tryAcceptWorkspaceInvite(user);
}
