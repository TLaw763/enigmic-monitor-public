import { NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import {
  auditRuns,
  siteMembers,
  sites,
  teamMembers,
  type TeamMember,
} from "@/lib/db/schema";
import { isDemoMode } from "@/lib/demo/config";
import {
  getDemoSessionId,
  getShowcaseSiteIds,
  getVisitorSite,
} from "@/lib/demo/session";

export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: 401 | 403 = 401,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export async function getCurrentUserId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

export async function requireUserId(): Promise<string> {
  const id = await getCurrentUserId();
  if (!id) throw new AuthError("Sign in required", 401);
  return id;
}

export async function getPrimaryMembership(
  userId: string,
): Promise<(TeamMember & { teamId: string }) | null> {
  const row = await db.query.teamMembers.findFirst({
    where: eq(teamMembers.userId, userId),
  });
  return row ?? null;
}

export async function requirePrimaryMembership(userId: string) {
  const membership = await getPrimaryMembership(userId);
  if (!membership) {
    throw new AuthError("No workspace membership", 403);
  }
  return membership;
}

export async function isTeamOwner(
  userId: string,
  teamId: string,
): Promise<boolean> {
  // Nobody owns anything in the public demo.
  if (isDemoMode()) return false;
  const row = await db.query.teamMembers.findFirst({
    where: and(
      eq(teamMembers.userId, userId),
      eq(teamMembers.teamId, teamId),
      eq(teamMembers.role, "owner"),
    ),
  });
  return Boolean(row);
}

export async function requireTeamOwner(userId: string, teamId: string) {
  if (!(await isTeamOwner(userId, teamId))) {
    throw new AuthError("Workspace owner access required", 403);
  }
}

/** Demo: the showcase sites plus the visitor's own live site. */
async function demoAccessibleSiteIds(): Promise<string[]> {
  const showcase = await getShowcaseSiteIds();
  const visitor = await getVisitorSite(await getDemoSessionId());
  return visitor ? [...showcase, visitor.siteId] : showcase;
}

export async function userCanAccessSite(
  userId: string,
  siteId: string,
): Promise<boolean> {
  if (isDemoMode()) {
    return (await demoAccessibleSiteIds()).includes(siteId);
  }
  const site = await db.query.sites.findFirst({
    where: eq(sites.id, siteId),
  });
  if (!site?.teamId) return false;

  const membership = await db.query.teamMembers.findFirst({
    where: and(
      eq(teamMembers.userId, userId),
      eq(teamMembers.teamId, site.teamId),
    ),
  });
  if (!membership) return false;
  if (membership.role === "owner") return true;

  const assigned = await db.query.siteMembers.findFirst({
    where: and(
      eq(siteMembers.userId, userId),
      eq(siteMembers.siteId, siteId),
    ),
  });
  return Boolean(assigned);
}

export async function requireSiteAccess(userId: string, siteId: string) {
  if (!(await userCanAccessSite(userId, siteId))) {
    throw new AuthError("You do not have access to this site", 403);
  }
}

export async function requireRunAccess(userId: string, runId: string) {
  const run = await db.query.auditRuns.findFirst({
    where: eq(auditRuns.id, runId),
    columns: { siteId: true },
  });
  if (!run) throw new AuthError("Run not found", 403);
  await requireSiteAccess(userId, run.siteId);
}

export async function getAccessibleSiteIds(userId: string): Promise<string[]> {
  if (isDemoMode()) return demoAccessibleSiteIds();
  const membership = await getPrimaryMembership(userId);
  if (!membership) return [];

  if (membership.role === "owner") {
    const rows = await db.query.sites.findMany({
      where: eq(sites.teamId, membership.teamId),
      columns: { id: true },
    });
    return rows.map((r) => r.id);
  }

  const rows = await db
    .select({ siteId: siteMembers.siteId })
    .from(siteMembers)
    .innerJoin(sites, eq(siteMembers.siteId, sites.id))
    .where(
      and(
        eq(siteMembers.userId, userId),
        eq(sites.teamId, membership.teamId),
      ),
    );

  return rows.map((r) => r.siteId);
}

export async function filterSitesByAccess<T extends { id: string }>(
  userId: string,
  list: T[],
): Promise<T[]> {
  const allowed = new Set(await getAccessibleSiteIds(userId));
  return list.filter((s) => allowed.has(s.id));
}

export function authErrorResponse(error: unknown): NextResponse {
  if (error instanceof AuthError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status },
    );
  }
  throw error;
}

export async function getTeamSiteIds(teamId: string): Promise<string[]> {
  const rows = await db.query.sites.findMany({
    where: eq(sites.teamId, teamId),
    columns: { id: true },
  });
  return rows.map((r) => r.id);
}

export async function setMemberSiteAccess(
  teamId: string,
  memberUserId: string,
  siteIds: string[],
): Promise<void> {
  const validSiteIds = new Set(await getTeamSiteIds(teamId));
  const next = siteIds.filter((id) => validSiteIds.has(id));

  await db
    .delete(siteMembers)
    .where(eq(siteMembers.userId, memberUserId));

  if (next.length === 0) return;

  await db.insert(siteMembers).values(
    next.map((siteId) => ({
      siteId,
      userId: memberUserId,
    })),
  );
}

export async function getMemberSiteIds(userId: string): Promise<string[]> {
  const rows = await db.query.siteMembers.findMany({
    where: eq(siteMembers.userId, userId),
    columns: { siteId: true },
  });
  return rows.map((r) => r.siteId);
}

export async function sitesInTeam(teamId: string, siteIds: string[]) {
  if (siteIds.length === 0) return [];
  return db.query.sites.findMany({
    where: and(eq(sites.teamId, teamId), inArray(sites.id, siteIds)),
  });
}
