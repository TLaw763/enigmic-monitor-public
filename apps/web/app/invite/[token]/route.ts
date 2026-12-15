import { NextResponse } from "next/server";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/lib/db";
import { teamInvites } from "@/lib/db/schema";
import { WORKSPACE_INVITE_COOKIE } from "@/lib/auth/constants";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;

  const invite = await db.query.teamInvites.findFirst({
    where: and(
      eq(teamInvites.token, token),
      gt(teamInvites.expiresAt, new Date()),
    ),
  });

  if (!invite) {
    return NextResponse.json(
      { error: "Invite not found or expired" },
      { status: 404 },
    );
  }

  const login = new URL("/login", request.url);
  login.searchParams.set("invited", "1");
  const response = NextResponse.redirect(login);
  response.cookies.set(WORKSPACE_INVITE_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
    secure: process.env.NODE_ENV === "production",
  });
  return response;
}
