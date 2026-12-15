import { redirect } from "next/navigation";
import { AddSiteForm } from "@/components/add-site-form";
import { auth } from "@/auth";
import { getPrimaryMembership, isTeamOwner } from "@/lib/auth/access";
import { listTeamGroups } from "@/lib/groups";

export default async function NewSitePage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string }>;
}) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/login");

  const membership = await getPrimaryMembership(userId);
  if (!membership || !(await isTeamOwner(userId, membership.teamId))) {
    redirect("/");
  }

  const groups = await listTeamGroups(membership.teamId);
  const { group } = await searchParams;
  const defaultGroupId = groups.some((g) => g.id === group) ? group : null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Add site</h1>
        <p className="text-muted-foreground">
          Configure a client site for monitoring and audits.
        </p>
      </div>
      <AddSiteForm
        groups={groups.map(({ id, name }) => ({ id, name }))}
        defaultGroupId={defaultGroupId}
      />
    </div>
  );
}
