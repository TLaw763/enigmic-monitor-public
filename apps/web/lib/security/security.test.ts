import { test } from "node:test";
import assert from "node:assert/strict";
import { compareVersions, versionInRange } from "@/lib/security/versions";
import { indexWordfenceFeed, matchWordfence } from "@/lib/security/wordfence";
import { matchPhp, parsePhpBranches, parsePhpReleases } from "@/lib/security/php";
import { applyKev, parseKevCves } from "@/lib/security/kev";
import { formatDigest } from "@/lib/security/notify";
import { inventoryComponents } from "@/lib/security/components";
import { parseWordPressInventory } from "@/lib/wordpress-inventory";
import type { InstalledComponent } from "@/lib/security/types";

test("compareVersions handles uneven lengths", () => {
  assert.equal(compareVersions("6.4", "6.4.0"), 0);
  assert.equal(compareVersions("6.4.1", "6.4"), 1);
  assert.equal(compareVersions("2.9.10", "2.10"), -1);
});

test("versionInRange respects bounds and inclusivity", () => {
  const range = { fromVersion: "*", toVersion: "3.2.1", toInclusive: true };
  assert.equal(versionInRange("3.2.1", range), true);
  assert.equal(versionInRange("3.2.2", range), false);
  assert.equal(versionInRange("0.1", range), true);
  assert.equal(
    versionInRange("3.2.1", { ...range, toInclusive: false }),
    false,
  );
  assert.equal(
    versionInRange("1.0", { fromVersion: "1.0", fromInclusive: false, toVersion: "2.0" }),
    false,
  );
  assert.equal(versionInRange("not-a-version", range), false);
});

const feed = {
  "aaa-1": {
    id: "aaa-1",
    title: "Contact Form 7 <= 5.9.4 - Reflected XSS",
    software: [
      {
        type: "plugin",
        slug: "contact-form-7",
        affected_versions: {
          "* - 5.9.4": {
            from_version: "*",
            from_inclusive: true,
            to_version: "5.9.4",
            to_inclusive: true,
          },
        },
        patched: true,
        patched_versions: ["5.9.5"],
      },
    ],
    cvss: { score: 6.1, rating: "Medium" },
    cve: "CVE-2026-0001",
    references: ["https://example.test/aaa-1"],
    published: "2026-10-20T00:00:00Z",
  },
  "bbb-2": {
    id: "bbb-2",
    title: "WordPress Core < 6.6.3 - Stored XSS",
    software: [
      {
        type: "core",
        slug: "wordpress",
        affected_versions: {
          "6.6 - 6.6.2": {
            from_version: "6.6",
            from_inclusive: true,
            to_version: "6.6.2",
            to_inclusive: true,
          },
        },
        patched_versions: ["6.6.3", "6.7.1"],
      },
    ],
    cvss: { score: 9.1 },
  },
  "ccc-3": {
    id: "ccc-3",
    title: "Informational only",
    informational: true,
    software: [
      {
        type: "plugin",
        slug: "contact-form-7",
        affected_versions: { all: { from_version: "*", to_version: "*" } },
      },
    ],
  },
  "ddd-4": {
    id: "ddd-4",
    title: "Unrelated plugin",
    software: [
      {
        type: "plugin",
        slug: "not-installed",
        affected_versions: { all: { from_version: "*", to_version: "*" } },
      },
    ],
  },
};

const components: InstalledComponent[] = [
  { type: "core", slug: "wordpress", name: "WordPress", version: "6.6.1", active: true },
  { type: "plugin", slug: "contact-form-7", name: "Contact Form 7", version: "5.9.3", active: false },
  { type: "plugin", slug: "akismet", name: "Akismet", version: "5.3", active: true },
];

test("Wordfence feed matches installed core and plugins only", () => {
  const index = indexWordfenceFeed(
    feed,
    new Set(["core:wordpress", "plugin:contact-form-7", "plugin:akismet"]),
  );
  const alerts = matchWordfence(components, index);
  const byId = new Map(alerts.map((alert) => [alert.advisoryId, alert]));

  assert.deepEqual([...byId.keys()].sort(), ["aaa-1", "bbb-2"]);
  assert.equal(byId.get("aaa-1")!.severity, "medium");
  assert.equal(byId.get("aaa-1")!.fixedVersion, "5.9.5");
  assert.equal(byId.get("aaa-1")!.url, "https://example.test/aaa-1");
  assert.equal(byId.get("bbb-2")!.severity, "critical");
  assert.equal(byId.get("bbb-2")!.fixedVersion, "6.6.3");
  assert.equal(
    byId.get("bbb-2")!.url,
    "https://www.wordfence.com/threat-intel/vulnerabilities/id/bbb-2",
  );
});

test("Wordfence feed: patched versions do not match", () => {
  const index = indexWordfenceFeed(feed, new Set(["plugin:contact-form-7"]));
  const alerts = matchWordfence(
    [{ ...components[1], version: "5.9.5" }],
    index,
  );
  assert.equal(alerts.length, 0);
});

const php = { type: "php" as const, slug: "php", name: "PHP", version: "8.3.10", active: true };

test("PHP: flags missed security releases on the same branch", () => {
  const releases = parsePhpReleases({
    "8.3.36": { tags: ["security"], date: "21 Oct 2026" },
    "8.3.35": { tags: ["security"], date: "24 Sep 2026" },
    "8.3.11": { tags: [], date: "01 Aug 2024" },
    "8.3.10": { tags: ["security"], date: "04 Jul 2024" },
  });
  const alerts = matchPhp(php, releases, []);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].advisoryId, "php-security-8.3.36");
  assert.equal(alerts[0].fixedVersion, "8.3.36");
  assert.match(alerts[0].title, /missing 2 security releases/);

  assert.equal(matchPhp({ ...php, version: "8.3.36" }, releases, []).length, 0);
});

test("PHP: flags end-of-life branches", () => {
  const branches = parsePhpBranches(
    {
      "8": {
        "8.3": { state: "security", security_support_end: "2027-12-31T00:00:00+00:00" },
        "8.2": { state: "security", security_support_end: "2026-12-31T00:00:00+00:00" },
        "8.1": { state: "eol", security_support_end: "2025-12-31T00:00:00+00:00" },
      },
    },
    new Date("2027-02-01T00:00:00Z"),
  );
  const alerts = matchPhp({ ...php, version: "8.1.2" }, [], branches);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].advisoryId, "php-eol-8.1");
  assert.match(alerts[0].title, /since 2025-12-31/);
  assert.equal(matchPhp(php, [], branches).length, 0);
  // 8.2 is still marked "security" but its end date has passed.
  assert.equal(matchPhp({ ...php, version: "8.2.35" }, [], branches).length, 1);
});

test("KEV raises known-exploited CVEs to critical", () => {
  const exploited = parseKevCves({
    vulnerabilities: [{ cveID: "CVE-2026-0001" }, { cveID: "CVE-2020-1" }],
  });
  const index = indexWordfenceFeed(feed, new Set(["plugin:contact-form-7"]));
  const [alert] = applyKev(matchWordfence(components, index), exploited);
  assert.equal(alert.activelyExploited, true);
  assert.equal(alert.severity, "critical");
});

test("inventoryComponents flattens plugin audit data", () => {
  const inventory = parseWordPressInventory({
    wordpress_inventory: {
      wordpress_version: "6.6.1",
      php_version: "8.3.10",
      plugins: [
        { name: "Contact Form 7", slug: "contact-form-7", version: "5.9.3", active: false },
        { name: "No slug", version: "1.0" },
      ],
      themes: [{ name: "Astra", slug: "astra", version: "4.1", active: true }],
    },
  });
  assert.ok(inventory);
  const keys = inventoryComponents(inventory!).map((c) => `${c.type}:${c.slug}@${c.version}`);
  assert.deepEqual(keys.sort(), [
    "core:wordpress@6.6.1",
    "php:php@8.3.10",
    "plugin:contact-form-7@5.9.3",
    "theme:astra@4.1",
  ]);
});

test("formatDigest groups by site, worst first", () => {
  const { subject, text } = formatDigest([
    {
      siteId: "s1",
      siteName: "Client A",
      source: "wordfence",
      advisoryId: "x",
      severity: "medium",
      title: "Medium thing",
      componentName: "Plugin",
      installedVersion: "1.0",
      fixedVersion: "1.1",
      activelyExploited: false,
      url: null,
    },
    {
      siteId: "s1",
      siteName: "Client A",
      source: "wordfence",
      advisoryId: "x",
      severity: "critical",
      title: "Critical thing",
      componentName: "Core",
      installedVersion: "6.6.1",
      fixedVersion: null,
      activelyExploited: true,
      url: "https://example.test",
    },
  ]);
  assert.equal(subject, "Enigmic Monitor: 2 new vulnerabilities on 1 site");
  assert.ok(text.indexOf("Critical thing") < text.indexOf("Medium thing"));
  assert.match(text, /EXPLOITED IN THE WILD/);
  assert.match(text, /update 1\.0 → 1\.1/);
});
