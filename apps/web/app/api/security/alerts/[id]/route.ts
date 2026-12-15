import { NextResponse } from "next/server";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { sites, vulnerabilityAlerts } from "@/lib/db/schema";
import {
  authErrorResponse,
  requireSiteAccess,
  requireTeamOwner,
  requireUserId,
} from "@/lib/auth/access";

const reviewSchema = z.object({
  dismissed: z.boolean(),
  note: z.string().trim().max(500).optional(),
});

// Mark an advisory reviewed (not applicable) or restore it. Owners only: a
// reviewed advisory stops notifying. A platform bulletin isn't tied to one
// app's dependencies, so its review covers every site in the workspace.
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await requireUserId();
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) {
      return NextResponse.json({ error: "Alert not found" }, { status: 404 });
    }

    const parsed = reviewSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 },
      );
    }

    const alert = await db.query.vulnerabilityAlerts.findFirst({
      where: eq(vulnerabilityAlerts.id, id),
      with: { site: { columns: { id: true, teamId: true } } },
    });
    if (!alert) {
      return NextResponse.json({ error: "Alert not found" }, { status: 404 });
    }
    await requireSiteAccess(userId, alert.siteId);
    if (!alert.site.teamId) {
      return NextResponse.json({ error: "Alert not found" }, { status: 404 });
    }
    await requireTeamOwner(userId, alert.site.teamId);

    const { dismissed, note } = parsed.data;
    const change = dismissed
      ? { dismissedAt: new Date(), dismissedBy: userId, dismissNote: note || null }
      : { dismissedAt: null, dismissedBy: null, dismissNote: null };

    let updated: { id: string }[];
    if (alert.componentType === "platform") {
      const teamSites = db
        .select({ id: sites.id })
        .from(sites)
        .where(eq(sites.teamId, alert.site.teamId));
      updated = await db
        .update(vulnerabilityAlerts)
        .set(change)
        .where(
          and(
            eq(vulnerabilityAlerts.source, alert.source),
            eq(vulnerabilityAlerts.advisoryId, alert.advisoryId),
            eq(vulnerabilityAlerts.componentType, "platform"),
            isNull(vulnerabilityAlerts.resolvedAt),
            inArray(vulnerabilityAlerts.siteId, teamSites),
          ),
        )
        .returning({ id: vulnerabilityAlerts.id });
    } else {
      updated = await db
        .update(vulnerabilityAlerts)
        .set(change)
        .where(eq(vulnerabilityAlerts.id, alert.id))
        .returning({ id: vulnerabilityAlerts.id });
    }

    return NextResponse.json({ dismissed, alerts: updated.length });
  } catch (error) {
    return authErrorResponse(error);
  }
}
