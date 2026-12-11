import type { SiteGroup } from "@/lib/db/schema";
import type { OpenAlertSummary } from "@/lib/security/queries";

/** Route segment for sites without a group (`/groups/ungrouped`). */
export const UNGROUPED_ID = "ungrouped";

interface GroupableSite {
  id: string;
  name: string;
  baseUrl: string;
  platform: string;
  groupId: string | null;
  uptimeChecks: Array<{ isUp: boolean }>;
}

export interface GroupCardData {
  href: string;
  name: string;
  description: string | null;
  sites: Array<{
    id: string;
    name: string;
    baseUrl: string;
    platform: string;
    isDown: boolean;
  }>;
  alertCount: number;
}

/**
 * One card per group (alphabetical), then "Ungrouped" for sites without a
 * group. `uptimeChecks` must be newest first.
 */
export function buildGroupCards({
  groups,
  sites,
  alertSummaries,
  includeEmptyGroups,
}: {
  groups: Pick<SiteGroup, "id" | "name" | "description">[];
  sites: GroupableSite[];
  alertSummaries: Map<string, OpenAlertSummary>;
  includeEmptyGroups: boolean;
}): GroupCardData[] {
  const knownIds = new Set(groups.map((group) => group.id));
  const byGroup = new Map<string, GroupableSite[]>();
  for (const site of sites) {
    const key =
      site.groupId && knownIds.has(site.groupId) ? site.groupId : UNGROUPED_ID;
    byGroup.set(key, [...(byGroup.get(key) ?? []), site]);
  }

  const toCard = (
    href: string,
    name: string,
    description: string | null,
    members: GroupableSite[],
  ): GroupCardData => ({
    href,
    name,
    description,
    sites: [...members]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((site) => ({
        id: site.id,
        name: site.name,
        baseUrl: site.baseUrl,
        platform: site.platform,
        isDown: site.uptimeChecks[0]?.isUp === false,
      })),
    alertCount: members.reduce(
      (sum, site) => sum + (alertSummaries.get(site.id)?.count ?? 0),
      0,
    ),
  });

  const cards = groups
    .filter((group) => includeEmptyGroups || byGroup.has(group.id))
    .map((group) =>
      toCard(
        `/groups/${group.id}`,
        group.name,
        group.description,
        byGroup.get(group.id) ?? [],
      ),
    );

  const ungrouped = byGroup.get(UNGROUPED_ID);
  if (ungrouped) {
    cards.push(toCard(`/groups/${UNGROUPED_ID}`, "Ungrouped", null, ungrouped));
  }
  return cards;
}
