import { NextResponse } from "next/server";
import { enqueueVulnerabilityScan } from "@/lib/queue";
import {
  authErrorResponse,
  requirePrimaryMembership,
  requireTeamOwner,
  requireUserId,
} from "@/lib/auth/access";

// Scans every WordPress site, so only workspace owners can trigger it.
export async function POST() {
  try {
    const userId = await requireUserId();
    const membership = await requirePrimaryMembership(userId);
    await requireTeamOwner(userId, membership.teamId);

    await enqueueVulnerabilityScan();
    return NextResponse.json({ queued: true }, { status: 202 });
  } catch (error) {
    return authErrorResponse(error);
  }
}
