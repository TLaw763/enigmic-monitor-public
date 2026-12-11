import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@enigmic-co/ui/PageContainer";
import { auth } from "@/auth";
import { Button } from "@/components/ui/button";
import { getPrimaryMembership, isTeamOwner } from "@/lib/auth/access";

export const metadata = { title: "Account" };

export default async function AccountPage() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/login");

  const membership = await getPrimaryMembership(userId);
  const owner = membership
    ? await isTeamOwner(userId, membership.teamId)
    : false;

  return (
    <div>
      <PageHeader
        title="Account"
        description="The Google account you are signed in with."
      />
      <dl className="max-w-2xl divide-y rounded-xl border bg-card text-sm">
        <div className="flex justify-between gap-4 px-4 py-3">
          <dt className="text-muted-foreground">Name</dt>
          <dd className="truncate">{session.user.name ?? "Not set"}</dd>
        </div>
        <div className="flex justify-between gap-4 px-4 py-3">
          <dt className="text-muted-foreground">Email</dt>
          <dd className="truncate">{session.user.email}</dd>
        </div>
        <div className="flex justify-between gap-4 px-4 py-3">
          <dt className="text-muted-foreground">Role</dt>
          <dd>{owner ? "Workspace owner" : "Member"}</dd>
        </div>
      </dl>
      {owner ? (
        <Button asChild variant="outline" className="mt-6">
          <Link href="/workspace">Workspace settings</Link>
        </Button>
      ) : null}
    </div>
  );
}
