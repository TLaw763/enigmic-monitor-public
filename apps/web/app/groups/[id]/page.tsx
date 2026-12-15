import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { listAccessibleSitesEnriched } from "@/lib/auth/site-queries";
import { getPrimaryMembership, isTeamOwner } from "@/lib/auth/access";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { SiteCard } from "@/components/site-card";
import { DeleteGroupButton, GroupForm } from "@/components/group-form";
import { markStaleAuditRuns } from "@/lib/stale-audit-runs.server";
import { openAlertSummaries } from "@/lib/security/queries";
import { findTeamGroup, listTeamGroups, UNGROUPED_ID } from "@/lib/groups";
import { canRunChecks, getDemoView } from "@/lib/demo/view";

export const dynamic = "force-dynamic";

export default async function GroupPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await markStaleAuditRuns();

  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/login");

  const membership = await getPrimaryMembership(userId);
  if (!membership) redirect("/");

  const isUngrouped = id === UNGROUPED_ID;
  const group = isUngrouped ? null : await findTeamGroup(membership.teamId, id);
  if (!isUngrouped && !group) notFound();

  const isOwner = await isTeamOwner(userId, membership.teamId);
  const demoView = await getDemoView();
  const allSites = await listAccessibleSitesEnriched(userId);
  const knownIds = isUngrouped
    ? new Set((await listTeamGroups(membership.teamId)).map((g) => g.id))
    : null;
  const groupSites = allSites
    .filter((site) =>
      knownIds
        ? !site.groupId || !knownIds.has(site.groupId)
        : site.groupId === group?.id,
    )
    .sort((a, b) => a.name.localeCompare(b.name));

  // Members only reach groups that hold a site assigned to them.
  if (!isOwner && groupSites.length === 0) notFound();

  const alertSummaries = await openAlertSummaries(
    groupSites.map((site) => site.id),
  );
  const title = group?.name ?? "Ungrouped";

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/"
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          ← All groups
        </Link>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            <p className="text-muted-foreground">
              {groupSites.length} {groupSites.length === 1 ? "site" : "sites"}
              {group?.description ? ` · ${group.description}` : ""}
              {isUngrouped ? " not in a group yet" : ""}
            </p>
          </div>
          {isOwner ? (
            <div className="flex flex-wrap gap-2">
              {group ? (
                <>
                  <GroupForm
                    group={group}
                    triggerLabel="Edit group"
                    triggerVariant="outline"
                  />
                  <DeleteGroupButton
                    groupId={group.id}
                    groupName={group.name}
                  />
                </>
              ) : null}
              <Button asChild>
                <Link
                  href={group ? `/sites/new?group=${group.id}` : "/sites/new"}
                >
                  Add site
                </Link>
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      {groupSites.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No sites in this group</CardTitle>
            <CardDescription>
              Add a site here, or move an existing one from its settings page.
            </CardDescription>
          </CardHeader>
          {isOwner && group ? (
            <CardContent>
              <Button asChild>
                <Link href={`/sites/new?group=${group.id}`}>Add site</Link>
              </Button>
            </CardContent>
          ) : null}
        </Card>
      ) : (
        <div className="grid gap-4">
          {groupSites.map((site) => (
            <SiteCard
              key={site.id}
              site={site}
              alertSummary={alertSummaries.get(site.id)}
              canRun={canRunChecks(demoView, site.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
