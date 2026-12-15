import { test } from "node:test";
import assert from "node:assert/strict";
import { parseNpmLock, parsePnpmLock } from "@/lib/security/lockfile";
import { osvAlert, type OsvVuln } from "@/lib/security/osv";
import {
  effectiveNodeMajor,
  matchNodeLine,
  parseNodeSchedule,
} from "@/lib/security/node-line";
import {
  bulletinAppliesToApp,
  bulletinNpmPackages,
  matchBulletins,
  parseBulletinFeed,
} from "@/lib/security/vercel";
import {
  formatDigest,
  isUrgent,
  webhookRequest,
  type NotifiableAlert,
} from "@/lib/security/notify";

const pnpmLock = `
lockfileVersion: '9.0'
importers:
  .:
    devDependencies:
      turbo:
        specifier: ^2.5.0
        version: 2.5.0
  apps/card-admin:
    dependencies:
      '@enigmic/contracts':
        specifier: workspace:*
        version: link:../../packages/contracts
      next:
        specifier: ^15.5.28
        version: 15.5.28(@opentelemetry/api@1.9.1)(react-dom@19.2.8(react@19.2.8))(react@19.2.8)
      react:
        specifier: ^19
        version: 19.2.8
    devDependencies:
      typescript:
        specifier: ^5
        version: 5.9.3
`;

test("pnpm lockfile: runtime deps of the importer, not dev or other importers", () => {
  const components = parsePnpmLock(pnpmLock, "apps/card-admin");
  assert.deepEqual(
    components?.map((c) => `${c.slug}@${c.version}`),
    ["next@15.5.28", "react@19.2.8"],
  );
  assert.deepEqual(parsePnpmLock(pnpmLock, "."), []);
  assert.equal(parsePnpmLock(pnpmLock, "apps/missing"), null);
});

test("npm lockfile: installed runtime dependencies, dev ones skipped", () => {
  const components = parseNpmLock(
    JSON.stringify({
      lockfileVersion: 3,
      packages: {
        "": { dependencies: { next: "^16", zod: "^3" }, devDependencies: { eslint: "^9" } },
        "node_modules/next": { version: "16.3.4" },
        "node_modules/zod": { version: "3.24.2" },
        "node_modules/eslint": { version: "9.0.0", dev: true },
      },
    }),
  );
  assert.deepEqual(
    components?.map((c) => `${c.slug}@${c.version}`),
    ["next@16.3.4", "zod@3.24.2"],
  );
});

const nextVuln: OsvVuln = {
  id: "GHSA-2464-fhr4-w9xw",
  summary: "Unauthenticated Remote Code Execution in Image Optimization API",
  aliases: ["CVE-2026-94481"],
  published: "2026-10-14T17:00:00Z",
  database_specific: { severity: "CRITICAL" },
  affected: [
    {
      package: { ecosystem: "npm", name: "next" },
      ranges: [{ type: "SEMVER", events: [{ introduced: "10.0.0" }, { fixed: "15.5.28" }] }],
    },
    {
      package: { ecosystem: "npm", name: "next" },
      ranges: [{ type: "SEMVER", events: [{ introduced: "16.0.0" }, { fixed: "16.4.1" }] }],
    },
  ],
};

test("OSV advisory -> alert with the right fix for the installed line", () => {
  const component = { type: "npm" as const, slug: "next", name: "next", version: "15.5.27", active: true };
  const alert = osvAlert(component, nextVuln);
  assert.equal(alert.severity, "critical");
  assert.equal(alert.fixedVersion, "15.5.28");
  assert.equal(alert.cve, "CVE-2026-94481");
  assert.equal(alert.url, "https://github.com/advisories/GHSA-2464-fhr4-w9xw");

  assert.equal(osvAlert({ ...component, version: "16.3.4" }, nextVuln).fixedVersion, "16.4.1");
  assert.equal(
    osvAlert(component, { id: "MAL-2026-1", summary: "Malicious code" }).severity,
    "critical",
  );
});

const schedule = parseNodeSchedule({
  v18: { lts: "2022-10-25", end: "2025-04-30" },
  v20: { lts: "2023-10-24", end: "2026-04-30" },
  v22: { lts: "2024-10-29", end: "2027-04-30" },
  v24: { lts: "2025-10-28", end: "2028-04-30" },
  v26: { lts: "2026-10-28", end: "2029-04-30" },
  "v0.12": { end: "2016-12-31" },
});
const oct23 = new Date("2026-10-23T12:00:00Z");

test("effective Node major follows Vercel's engines override", () => {
  // card-web: setting 22.x, engines ">=22" -> Vercel builds on 24.x.
  assert.equal(effectiveNodeMajor("22.x", ">=22", schedule, oct23), 24);
  assert.equal(effectiveNodeMajor("22.x", null, schedule, oct23), 22);
  assert.equal(effectiveNodeMajor("24.x", "22.x", schedule, oct23), 22);
  assert.equal(effectiveNodeMajor("20.x", "not a range", schedule, oct23), 20);
});

test("Node line: end-of-life and upcoming end-of-life", () => {
  const [eol] = matchNodeLine(20, schedule, oct23);
  assert.equal(eol.advisoryId, "node-eol-20");
  assert.equal(eol.severity, "high");

  assert.deepEqual(matchNodeLine(22, schedule, oct23), []);
  const [soon] = matchNodeLine(22, schedule, new Date("2027-02-01T00:00:00Z"));
  assert.equal(soon.advisoryId, "node-eol-soon-22");
  assert.equal(soon.severity, "medium");
});

const feed = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <title type="html"><![CDATA[Node.js security advisory: Brotli decoder RCE (CVE-2026-111497)]]></title>
    <link href="https://vercel.com/kb/bulletin/node-js-security-advisory"/>
    <updated>2026-10-21T00:00:00.000Z</updated>
  </entry>
  <entry>
    <title type="html"><![CDATA[How to set up a custom domain]]></title>
    <link href="https://vercel.com/kb/guide/custom-domain"/>
    <updated>2026-10-22T00:00:00.000Z</updated>
  </entry>
  <entry>
    <title type="html"><![CDATA[Old &amp; resolved]]></title>
    <link href="https://vercel.com/kb/bulletin/old-one"/>
    <updated>2025-12-26T22:22:37.670Z</updated>
  </entry>
</feed>`;

test("bulletin feed: only recent /kb/bulletin/ entries become alerts", () => {
  const bulletins = parseBulletinFeed(feed);
  assert.deepEqual(bulletins.map((b) => b.slug), ["node-js-security-advisory", "old-one"]);
  assert.equal(bulletins[0].cve, "CVE-2026-111497");
  assert.equal(bulletins[1].title, "Old & resolved");

  const alerts = matchBulletins(bulletins, oct23);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].advisoryId, "node-js-security-advisory");
  // Remote code execution in the title makes a bulletin critical.
  assert.equal(alerts[0].severity, "critical");
});

test("bulletins for other runtimes don't apply to the Node apps", () => {
  const bulletin = (slug: string, title: string) => ({
    slug,
    title,
    url: `https://vercel.com/kb/bulletin/${slug}`,
    updated: new Date("2026-10-22T00:00:00Z"),
    cve: null,
  });
  const alerts = matchBulletins(
    [
      bulletin("php2shell", "PHP security advisory: php2shell"),
      bulletin("python-ssrf", "Python runtime advisory: SSRF in urllib"),
      bulletin("next-dos", "Next.js security advisory: Server Actions DoS"),
      bulletin("platform", "Security update for Deployment Protection"),
    ],
    oct23,
  );
  assert.deepEqual(
    alerts.map((alert) => [alert.advisoryId, alert.severity]),
    [
      ["next-dos", "high"],
      ["platform", "high"],
    ],
  );
});

test("a bulletin about npm packages applies only to apps that install them", () => {
  const betterAuth = bulletinNpmPackages(
    "Better Auth 1.7.16 is [available on npm](https://www.npmjs.com/package/better-auth) now. " +
      "See also [expo](https://npmjs.com/package/@better-auth/expo).",
  );
  assert.deepEqual(betterAuth, ["better-auth", "@better-auth/expo"]);

  const app = (...slugs: string[]) => slugs.map((slug) => ({ slug }));
  assert.equal(bulletinAppliesToApp(betterAuth, app("next", "react")), false);
  assert.equal(bulletinAppliesToApp(betterAuth, app("next", "better-auth")), true);
  // A scoped sibling counts: the release ships every package together.
  assert.equal(bulletinAppliesToApp(betterAuth, app("@better-auth/stripe")), true);
  // Not a lookalike name.
  assert.equal(bulletinAppliesToApp(betterAuth, app("better-auth-ui-kit")), false);
  assert.equal(bulletinAppliesToApp(["next"], app("next", "react")), true);
});

test("a bulletin that names no npm package can't be ruled out", () => {
  const kernel = bulletinNpmPackages(
    "Apply your distribution's kernel update. See the [AWS bulletin](https://aws.amazon.com/security/).",
  );
  assert.deepEqual(kernel, []);
  assert.equal(bulletinAppliesToApp(kernel, [{ slug: "next" }]), true);
  assert.equal(bulletinAppliesToApp(kernel, []), true);
});

test("urgent = critical or known-exploited", () => {
  assert.equal(isUrgent({ severity: "critical", activelyExploited: false }), true);
  assert.equal(isUrgent({ severity: "medium", activelyExploited: true }), true);
  assert.equal(isUrgent({ severity: "high", activelyExploited: false }), false);
});

test("ntfy webhook carries priority, tags and the access token", () => {
  const init = webhookRequest("https://ntfy.example.com/alerts", "Subject", "Body", 5, "tk_test");
  const headers = init.headers as Record<string, string>;
  assert.equal(headers.Title, "Subject");
  assert.equal(headers.Priority, "5");
  assert.equal(headers.Tags, "rotating_light");
  assert.equal(headers.Authorization, "Bearer tk_test");
  assert.equal(init.body, "Body");

  const quiet = webhookRequest("https://ntfy.example.com/alerts", "OK", "Body", 2);
  assert.equal((quiet.headers as Record<string, string>).Authorization, undefined);

  const discord = webhookRequest("https://discord.com/api/webhooks/1/x", "S", "Body", 5);
  assert.equal(JSON.parse(discord.body as string).content, "URGENT: Body");
});

test("digest lists a bulletin once with every affected site", () => {
  const bulletin = (siteId: string, siteName: string): NotifiableAlert => ({
    siteId,
    siteName,
    source: "vercel-bulletin",
    advisoryId: "node-js-security-advisory",
    severity: "high",
    title: "Vercel bulletin: Node.js security advisory",
    componentName: "Vercel",
    installedVersion: "",
    fixedVersion: null,
    activelyExploited: false,
    url: "https://vercel.com/kb/bulletin/node-js-security-advisory",
  });
  const { subject, text } = formatDigest([
    bulletin("a", "card-web"),
    bulletin("b", "competition-web"),
    {
      siteId: "a",
      siteName: "card-web",
      source: "osv",
      advisoryId: "GHSA-2464-fhr4-w9xw",
      severity: "critical",
      title: "next: Unauthenticated RCE",
      componentName: "next",
      installedVersion: "15.5.27",
      fixedVersion: "15.5.28",
      activelyExploited: false,
      url: null,
    },
  ]);
  assert.equal(
    subject,
    "Enigmic Monitor: 1 new vulnerability and 1 Vercel bulletin on 2 sites",
  );
  assert.equal(text.match(/Node\.js security advisory/g)?.length, 1);
  assert.match(text, /Affects: card-web, competition-web/);
  assert.match(text, /update 15\.5\.27 → 15\.5\.28/);
});

const names = (components: { name: string; version: string }[] | null) =>
  (components ?? []).map((c) => `${c.name}@${c.version}`).sort();

// pnpm v9 monorepo: the app links a workspace package that depends on zod.
const PNPM_V9 = `
lockfileVersion: '9.0'
importers:
  .:
    devDependencies:
      turbo:
        specifier: ^2
        version: 2.5.0
  apps/web:
    dependencies:
      '@enigmic/contracts':
        specifier: workspace:*
        version: link:../../packages/contracts
      next:
        specifier: ^15
        version: 15.5.28(react@19.2.8)
      string-width-cjs:
        specifier: npm:string-width@^4
        version: string-width@4.2.3
    devDependencies:
      typescript:
        specifier: ^5
        version: 5.8.2
  packages/contracts:
    dependencies:
      zod:
        specifier: ^3
        version: 3.25.76
snapshots:
  next@15.5.28(react@19.2.8):
    dependencies:
      '@next/env': 15.5.28
      react: 19.2.8
    optionalDependencies:
      sharp: 0.34.1
  '@next/env@15.5.28': {}
  react@19.2.8: {}
  sharp@0.34.1: {}
  string-width@4.2.3: {}
  typescript@5.8.2: {}
  turbo@2.5.0: {}
  zod@3.25.76: {}
`;

test("pnpm v9: walks production deps, workspace links and aliases", () => {
  assert.deepEqual(names(parsePnpmLock(PNPM_V9, "apps/web")), [
    "@next/env (via next)@15.5.28",
    "next@15.5.28",
    "react (via next)@19.2.8",
    "sharp (via next)@0.34.1",
    "string-width@4.2.3",
    "zod (via @enigmic/contracts)@3.25.76",
  ]);
});

test("pnpm: unknown importer returns null", () => {
  assert.equal(parsePnpmLock(PNPM_V9, "apps/missing"), null);
});

test("pnpm v6: reads the graph from /-prefixed packages", () => {
  const lock = `
lockfileVersion: '6.0'
dependencies:
  next:
    specifier: ^15
    version: 15.5.28
packages:
  /next@15.5.28:
    dependencies:
      zod: 3.25.76
  /zod@3.25.76:
    dev: false
`;
  assert.deepEqual(names(parsePnpmLock(lock, ".")), [
    "next@15.5.28",
    "zod (via next)@3.25.76",
  ]);
});

test("npm: skips dev packages and labels transitive ones", () => {
  const lock = JSON.stringify({
    lockfileVersion: 3,
    packages: {
      "": { dependencies: { next: "^15" }, devDependencies: { typescript: "^5" } },
      "node_modules/next": { version: "15.5.28" },
      "node_modules/zod": { version: "3.25.76" },
      "node_modules/next/node_modules/semver": { version: "7.6.0" },
      "node_modules/typescript": { version: "5.8.2", dev: true },
    },
  });
  assert.deepEqual(names(parseNpmLock(lock)), [
    "next@15.5.28",
    "semver (via next)@7.6.0",
    "zod (transitive)@3.25.76",
  ]);
});
