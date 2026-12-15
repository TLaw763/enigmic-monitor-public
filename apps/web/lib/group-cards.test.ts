import { test } from "node:test";
import assert from "node:assert/strict";
import { buildGroupCards, UNGROUPED_ID } from "./group-cards";
import type { OpenAlertSummary } from "./security/queries";

const site = (
  id: string,
  groupId: string | null,
  overrides: Partial<{ name: string; platform: string; isUp: boolean }> = {},
) => ({
  id,
  name: overrides.name ?? id,
  baseUrl: `https://${id}.example.com`,
  platform: overrides.platform ?? "generic",
  groupId,
  uptimeChecks: overrides.isUp === undefined ? [] : [{ isUp: overrides.isUp }],
});

const groups = [
  { id: "g-apps", name: "Enigmic apps", description: "Own apps" },
  { id: "g-empty", name: "Empty", description: null },
];

test("sorts sites into their groups, then Ungrouped last", () => {
  const cards = buildGroupCards({
    groups,
    sites: [
      site("b", "g-apps", { name: "Beta", platform: "vercel" }),
      site("a", "g-apps", { name: "Alpha", platform: "vercel" }),
      site("w", null, { platform: "wordpress" }),
      site("orphan", "g-deleted"),
    ],
    alertSummaries: new Map(),
    includeEmptyGroups: true,
  });

  assert.deepEqual(
    cards.map((card) => [card.href, card.sites.map((s) => s.id)]),
    [
      ["/groups/g-apps", ["a", "b"]],
      ["/groups/g-empty", []],
      [`/groups/${UNGROUPED_ID}`, ["orphan", "w"]],
    ],
  );
});

test("hides empty groups for members and skips Ungrouped when empty", () => {
  const cards = buildGroupCards({
    groups,
    sites: [site("a", "g-apps")],
    alertSummaries: new Map(),
    includeEmptyGroups: false,
  });
  assert.deepEqual(
    cards.map((card) => card.name),
    ["Enigmic apps"],
  );
});

test("counts alerts and down sites per group", () => {
  const alerts = new Map<string, OpenAlertSummary>([
    ["a", { count: 2, worst: "high" }],
    ["b", { count: 1, worst: "critical" }],
  ]);
  const [card] = buildGroupCards({
    groups: [groups[0]],
    sites: [
      site("a", "g-apps", { isUp: false }),
      site("b", "g-apps", { isUp: true }),
      site("c", "g-apps"),
    ],
    alertSummaries: alerts,
    includeEmptyGroups: true,
  });
  assert.equal(card.alertCount, 3);
  assert.deepEqual(
    card.sites.map((s) => s.isDown),
    [true, false, false],
  );
});
