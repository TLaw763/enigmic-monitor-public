import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isLighthouseCandidate,
  selectLighthouseUrls,
} from "./workers/lighthouse-urls";

const base = "https://example.com";

test("non-HTML URLs from findings are skipped (2026-10-27 audit errors)", () => {
  assert.equal(
    isLighthouseCandidate("https://example.com/wp-json/wp/v2/users", base),
    false,
  );
  assert.equal(
    isLighthouseCandidate(
      "https://example.com/?rest_route=/wp/v2/users",
      base,
    ),
    false,
  );
  assert.equal(
    isLighthouseCandidate(
      "https://www.googletagmanager.com/gtag/js?id=G-XXXXXXXXXX.map",
      base,
    ),
    false,
  );
  assert.equal(
    isLighthouseCandidate("https://example.com/xmlrpc.php", base),
    false,
  );
  assert.equal(
    isLighthouseCandidate("https://example.com/wp-admin/", base),
    false,
  );
  assert.equal(
    isLighthouseCandidate("https://example.com/feed/", base),
    false,
  );
  assert.equal(
    isLighthouseCandidate("https://example.com/api/health", base),
    false,
  );
  assert.equal(
    isLighthouseCandidate("https://example.com/app.js.map", base),
    false,
  );
});

test("pages on the site, with or without www, are kept", () => {
  assert.equal(isLighthouseCandidate("https://example.com/", base), true);
  assert.equal(
    isLighthouseCandidate("https://www.example.com/contact", base),
    true,
  );
  assert.equal(
    isLighthouseCandidate("https://example.com/blog/feeding-guide", base),
    true,
  );
  assert.equal(
    isLighthouseCandidate("https://example.com/apiary-tours", base),
    true,
  );
  assert.equal(
    isLighthouseCandidate("https://example.com/index.php?p=12", base),
    true,
  );
});

test("selectLighthouseUrls keeps the base first and caps the count", () => {
  const urls = selectLighthouseUrls({ baseUrl: base, lighthousePages: 3 }, [
    "https://example.com/wp-json/wp/v2/users",
    "https://example.com/about",
    "https://www.googletagmanager.com/gtag/js?id=G-X.map",
    "https://example.com/about",
    "https://example.com/contact",
    "https://example.com/news",
  ]);
  assert.deepEqual(urls, [
    "https://example.com",
    "https://example.com/about",
    "https://example.com/contact",
  ]);
});
