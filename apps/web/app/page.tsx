import Link from "next/link";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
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
import { GroupCard } from "@/components/group-card";
import { GroupForm } from "@/components/group-form";
import { markStaleAuditRuns } from "@/lib/stale-audit-runs.server";
import { openAlertSummaries } from "@/lib/security/queries";
import { listTeamGroups } from "@/lib/groups";
import { buildGroupCards } from "@/lib/group-cards";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  await markStaleAuditRuns();

  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/login");

  const membership = await getPrimaryMembership(userId);
  if (!membership) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>No workspace access</CardTitle>
          <CardDescription>
            Ask your team lead for an invite link, then sign in with the invited
            Google account.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const canAddSite = await isTeamOwner(userId, membership.teamId);
  const allSites = await listAccessibleSitesEnriched(userId);
  const alertSummaries = await openAlertSummaries(
    allSites.map((site) => site.id),
  );
  const groups = await listTeamGroups(membership.teamId);
  const groupCards = buildGroupCards({
    groups,
    sites: allSites,
    alertSummaries,
    // Members only see groups holding sites assigned to them.
    includeEmptyGroups: canAddSite,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Sites</h1>
          <p className="text-muted-foreground">
            Monitor and audit maintained client websites, grouped.
          </p>
        </div>
        {canAddSite ? (
          <div className="flex gap-2">
            <GroupForm triggerLabel="New group" triggerVariant="outline" />
            <Button asChild>
              <Link href="/sites/new">Add site</Link>
            </Button>
          </div>
        ) : null}
      </div>

      {groupCards.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No sites yet</CardTitle>
            <CardDescription>
              Add your first client site to start monitoring and auditing.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {canAddSite ? (
              <Button asChild>
                <Link href="/sites/new">Add site</Link>
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {groupCards.map((card) => (
            <GroupCard key={card.href} {...card} />
          ))}
        </div>
      )}
    </div>
  );
}
