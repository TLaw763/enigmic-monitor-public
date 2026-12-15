import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { auditRuns, demoVisitorSites, sites } from "@/lib/db/schema";
import { DEFAULT_TEAM_ID } from "@/lib/auth/constants";
import { normalizeAuditUrl } from "@/lib/audit-insights";
import { enqueueAudit, enqueueUptime } from "@/lib/queue";
import {
  DEMO_LIMITS,
  DEMO_SESSION_COOKIE,
  isDemoMode,
} from "@/lib/demo/config";
import {
  countActiveVisitorSites,
  getDemoSessionId,
  getVisitorSite,
  hashIp,
  purgeExpiredVisitorSites,
  takeSiteCreationSlot,
} from "@/lib/demo/session";
import { assertPublicUrl, UnsafeUrlError } from "@/lib/demo/public-url";

const bodySchema = z.object({
  url: z.string().min(4).max(500),
});

function notDemo() {
  return NextResponse.json({ error: "Not found" }, { status: 404 });
}

function clientIp(request: Request): string | null {
  // The demo is only reachable through the Cloudflare tunnel (it listens on
  // 127.0.0.1), so this header is Cloudflare's, not the visitor's.
  return (
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    null
  );
}

/** Add the visitor's one site and start its first audit + uptime check. */
export async function POST(request: Request) {
  if (!isDemoMode()) return notDemo();

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a URL" }, { status: 400 });
  }

  let sessionId = await getDemoSessionId();
  if (await getVisitorSite(sessionId)) {
    return NextResponse.json(
      { error: "You already have a site in this demo. Remove it to add another." },
      { status: 409 },
    );
  }

  let url: URL;
  try {
    const raw = parsed.data.url.trim();
    url = await assertPublicUrl(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch (err) {
    const message = err instanceof UnsafeUrlError ? err.message : "Invalid URL";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  await purgeExpiredVisitorSites();
  if ((await countActiveVisitorSites()) >= DEMO_LIMITS.maxActiveVisitorSites) {
    return NextResponse.json(
      { error: "The demo is busy right now. Try again in a little while." },
      { status: 503 },
    );
  }

  const ipHash = hashIp(clientIp(request));
  if (!takeSiteCreationSlot(ipHash, DEMO_LIMITS.sitesPerIpPerHour, 60 * 60 * 1000)) {
    return NextResponse.json(
      { error: `You can add ${DEMO_LIMITS.sitesPerIpPerHour} sites an hour in the demo.` },
      { status: 429 },
    );
  }

  sessionId ??= randomBytes(24).toString("hex");
  const baseUrl = normalizeAuditUrl(url.origin);
  const expiresAt = new Date(Date.now() + DEMO_LIMITS.visitorSiteTtlMs);

  const site = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(sites)
      .values({
        teamId: DEFAULT_TEAM_ID,
        groupId: null,
        name: url.hostname,
        clientName: "Your site (demo)",
        baseUrl,
        platform: "generic",
        maxPages: DEMO_LIMITS.maxPages,
        lighthousePages: DEMO_LIMITS.lighthousePages,
        browserMode: false,
        // Not in the daily schedule: visitor sites are checked on request only.
        enabled: false,
      })
      .returning();
    await tx.insert(demoVisitorSites).values({
      siteId: created.id,
      sessionId: sessionId!,
      ipHash,
      auditsUsed: 1,
      uptimeChecksUsed: 1,
      expiresAt,
    });
    return created;
  });

  const [run] = await db
    .insert(auditRuns)
    .values({ siteId: site.id, type: "audit", status: "pending" })
    .returning();
  await enqueueAudit(site.id, run.id);
  await enqueueUptime(site.id);

  (await cookies()).set(DEMO_SESSION_COOKIE, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    // No maxAge/expires: a session cookie, gone when the browser closes.
  });

  return NextResponse.json(
    { siteId: site.id, expiresAt: expiresAt.toISOString() },
    { status: 201 },
  );
}

/** Remove the visitor's site now. */
export async function DELETE() {
  if (!isDemoMode()) return notDemo();
  const visitor = await getVisitorSite(await getDemoSessionId());
  if (visitor) {
    await db.delete(sites).where(eq(sites.id, visitor.siteId));
  }
  return NextResponse.json({ removed: Boolean(visitor) });
}
