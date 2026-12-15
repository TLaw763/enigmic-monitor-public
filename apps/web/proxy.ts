import NextAuth from "next-auth";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import authConfig from "@/auth.config";

const { auth } = NextAuth(authConfig);

const authProxy = auth((req) => {
  const { pathname } = req.nextUrl;

  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/invite") ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/api/cron") ||
    pathname.startsWith("/api/invite/")
  ) {
    return;
  }

  if (!req.auth) {
    const login = new URL("/login", req.nextUrl.origin);
    login.searchParams.set(
      "callbackUrl",
      req.nextUrl.pathname + req.nextUrl.search,
    );
    return Response.redirect(login);
  }
});

/** Pages a demo visitor has no use for: accounts, workspace, site admin. */
const DEMO_HIDDEN_PAGES =
  /^\/(login|invite|account|workspace|sites\/new)(\/|$)|^\/sites\/[^/]+\/settings(\/|$)/;

/**
 * The only writes a demo visitor can make. The routes themselves check that
 * the site is the visitor's own and within its limits.
 */
const DEMO_WRITES: Array<[string, RegExp]> = [
  ["POST", /^\/api\/demo\/site$/],
  ["DELETE", /^\/api\/demo\/site$/],
  ["POST", /^\/api\/sites\/[^/]+\/audit$/],
  ["POST", /^\/api\/sites\/[^/]+\/uptime$/],
];

function demoProxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (DEMO_HIDDEN_PAGES.test(pathname)) {
    return NextResponse.redirect(new URL("/", req.nextUrl.origin));
  }

  if (pathname.startsWith("/api/")) {
    // No sign-in, invites, cron or workspace API in the demo.
    if (
      /^\/api\/(auth|invite|cron|workspace|groups|security)(\/|$)/.test(pathname)
    ) {
      return NextResponse.json({ error: "Not available in the demo" }, { status: 404 });
    }
    const method = req.method.toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      const allowed = DEMO_WRITES.some(
        ([m, re]) => m === method && re.test(pathname),
      );
      if (!allowed) {
        return NextResponse.json(
          { error: "The demo is read-only" },
          { status: 403 },
        );
      }
    }
  }

  return NextResponse.next();
}

export default function proxy(req: NextRequest, event: NextFetchEvent) {
  if (process.env.DEMO_MODE === "true") return demoProxy(req);
  return authProxy(req, event as never);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
