import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { siteGroups } from "@/lib/db/schema";
import { AuthError } from "@/lib/auth/access";

export { UNGROUPED_ID } from "@/lib/group-cards";

export async function listTeamGroups(teamId: string) {
  return db.query.siteGroups.findMany({
    where: eq(siteGroups.teamId, teamId),
    orderBy: [asc(siteGroups.name)],
  });
}

export async function findTeamGroup(teamId: string, groupId: string) {
  if (!isUuid(groupId)) return null;
  const group = await db.query.siteGroups.findFirst({
    where: and(eq(siteGroups.id, groupId), eq(siteGroups.teamId, teamId)),
  });
  return group ?? null;
}

/** Throws unless `groupId` is null or a group in the team. */
export async function requireGroupInTeam(
  teamId: string,
  groupId: string | null | undefined,
) {
  if (!groupId) return;
  if (!(await findTeamGroup(teamId, groupId))) {
    throw new AuthError("Group not found in this workspace", 403);
  }
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}
