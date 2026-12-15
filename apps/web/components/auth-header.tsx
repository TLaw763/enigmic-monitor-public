import { auth } from "@/auth";
import { HeaderBar } from "@/components/header-bar";
import { getPrimaryMembership, isTeamOwner } from "@/lib/auth/access";
import { isDemoMode } from "@/lib/demo/config";

/** Reads the session on the server; the shared Enigmic header renders it. */
export async function AuthHeader() {
  if (isDemoMode()) return <HeaderBar displayName={null} owner={false} demo />;
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return <HeaderBar displayName={null} owner={false} />;

  const membership = await getPrimaryMembership(userId);
  const owner = membership
    ? await isTeamOwner(userId, membership.teamId)
    : false;

  return (
    <HeaderBar
      displayName={session.user.name ?? session.user.email ?? "Account"}
      owner={owner}
    />
  );
}
