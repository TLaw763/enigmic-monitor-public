import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { sites } from "@/lib/db/schema";
import { SiteSettingsForm } from "@/components/site-settings-form";
import { auth } from "@/auth";
import {
  getPrimaryMembership,
  isTeamOwner,
  requireSiteAccess,
} from "@/lib/auth/access";
import { listTeamGroups } from "@/lib/groups";

export const dynamic = "force-dynamic";

export default async function SiteSettingsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const session = await auth();
  if (!session?.user?.id) notFound();
  try {
    await requireSiteAccess(session.user.id, id);
  } catch {
    notFound();
  }

  const site = await db.query.sites.findFirst({
    where: eq(sites.id, id),
  });

  if (!site) notFound();

  const { wordpressAuditKey, ...safeSite } = site;

  const userId = session?.user?.id;
  const membership = userId ? await getPrimaryMembership(userId) : null;
  const groups =
    userId && membership && (await isTeamOwner(userId, membership.teamId))
      ? (await listTeamGroups(membership.teamId)).map(({ id, name }) => ({
          id,
          name,
        }))
      : null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link
          href={`/sites/${site.id}`}
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          ← Back to {site.name}
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">
          Site settings
        </h1>
        <p className="text-muted-foreground">{site.clientName}</p>
      </div>
      <SiteSettingsForm
        site={{
          ...safeSite,
          wordpressAuditKeyConfigured: Boolean(wordpressAuditKey),
        }}
        groups={groups}
      />
    </div>
  );
}
