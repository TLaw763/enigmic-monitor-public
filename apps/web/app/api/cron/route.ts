import { NextResponse } from "next/server";
import {
  enqueueVulnerabilityScan,
  scheduleAllSites,
  scheduleUptimeForAll,
} from "@/lib/queue";
import { isCronAuthorized } from "@/lib/cron-auth";

export async function GET(request: Request) {
  if (
    !isCronAuthorized(
      request.headers.get("authorization"),
      process.env.CRON_SECRET,
    )
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type") ?? "uptime";

  if (type === "security") {
    await enqueueVulnerabilityScan();
    return NextResponse.json({ queued: true, type });
  }

  let count = 0;
  if (type === "audit") {
    count = await scheduleAllSites();
  } else {
    count = await scheduleUptimeForAll();
  }

  return NextResponse.json({ scheduled: count, type });
}
