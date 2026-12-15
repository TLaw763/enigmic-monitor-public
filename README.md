# Enigmic Monitor

A self-hosted dashboard that watches a set of websites and web apps: uptime,
scheduled audits, Lighthouse performance, and security advisories that match
what each site actually runs. I built it on my own time to keep an eye on the
sites I maintain and on my own Enigmic apps, and it runs every day.

This is a **read-only public snapshot**, published from a private repository.
Deployment files and server runbooks are not included.

## What it does

- **Uptime**: response time, availability and TLS certificate expiry, every 6 hours.
- **Site audits**: pages are found through `sitemap.xml` (with a link-crawl
  fallback) and checked for SEO, metadata, accessibility hygiene and production
  defects. Two runs can be compared to see what is new and what was fixed.
- **Lighthouse**: scores and Core Web Vitals on key pages, with a request
  waterfall and a breakdown of the largest paint for each page.
- **Vulnerability alerts**: a daily match of each WordPress site's core,
  plugins, themes and PHP version, and each Next.js app's lockfile and Node.js
  line, against published advisories. Alerts go out by webhook, push (ntfy) or
  email, routed by severity, and an owner can mark one as not applicable.
- **Reports**: an audit exports to PDF or Word.
- **Workspaces**: Google sign-in, owners and members, per-site access, invites.

## What's here

```text
apps/web/                 Next.js 16 app: dashboard, API routes, BullMQ workers (workers/, lib/workers/)
apps/companion plugin/    WordPress plugin (PHP): read-only inventory endpoint behind an API key
packages/audit-engine/    Python crawler and checker (standard library; Playwright optional)
docker-compose.yml        PostgreSQL and Redis for local development
```

- TypeScript, Next.js (App Router), Drizzle with PostgreSQL, BullMQ on Redis,
  Auth.js, Zod, Tailwind.
- Every API route checks the signed-in user's workspace role and site access
  itself (`apps/web/lib/auth/access.ts`); the page-level redirect is not relied on.
- The WordPress audit key is stored server-side and never sent back to the browser.
- Workers schedule their own jobs, and a stale-run sweep recovers audits whose
  worker died.
- Tests run with the Node test runner and need no database: `pnpm test`.

## Running it

Needs Node 24, pnpm (`corepack enable`), Python 3 and Docker.

```bash
docker compose up -d                      # PostgreSQL and Redis
cp .env.example apps/web/.env.local       # set AUTH_SECRET, the Google OAuth pair, CRON_SECRET
pnpm install
pnpm db:push
pnpm dev                                  # dashboard on http://localhost:3005
pnpm worker                               # background jobs, in a second terminal
```

The first owner is whoever signs in with an address listed in
`AUTH_BOOTSTRAP_OWNER_EMAIL`. The advisory sources and alert channels are
optional and described in `.env.example`.

Built by [Diego Aquino](https://portfolio.enigmic.co.za).
