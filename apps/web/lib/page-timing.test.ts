import { test } from "node:test";
import assert from "node:assert/strict";
import {
  diagnosePageTiming,
  extractPageTiming,
  requestKind,
} from "./page-timing";

function lhr() {
  return {
    audits: {
      "network-requests": {
        details: {
          items: [
            {
              url: "https://shop.example/",
              resourceType: "Document",
              mimeType: "text/html",
              statusCode: 200,
              rendererStartTime: 0,
              networkRequestTime: 2.4,
              networkEndTime: 1900.2,
              transferSize: 12000,
              resourceSize: 50000,
              priority: "VeryHigh",
              protocol: "h2",
              entity: "example",
            },
            {
              url: "https://cdn.tracker.test/pixel.js",
              resourceType: "Script",
              statusCode: 200,
              rendererStartTime: 2100,
              networkRequestTime: 2150,
              networkEndTime: 2400,
              transferSize: 900,
              resourceSize: 2000,
              entity: "Tracker",
            },
            {
              url: "https://shop.example/theme.css",
              resourceType: "Stylesheet",
              statusCode: 200,
              rendererStartTime: 1910,
              networkRequestTime: 1915,
              networkEndTime: 2600,
              transferSize: 80000,
              resourceSize: 400000,
              entity: "example",
            },
            { url: "data:image/png;base64,AAAA", resourceType: "Image" },
          ],
        },
      },
      "render-blocking-insight": {
        details: { items: [{ url: "https://shop.example/theme.css" }] },
      },
      metrics: {
        details: {
          items: [
            {
              firstContentfulPaint: 4100,
              largestContentfulPaint: 6200,
              observedFirstContentfulPaint: 2700,
              observedLargestContentfulPaint: 3100,
              observedDomContentLoaded: 0,
              observedLoad: 3500,
            },
          ],
        },
      },
      "lcp-breakdown-insight": {
        details: {
          items: [
            {
              type: "table",
              items: [
                {
                  subpart: "timeToFirstByte",
                  label: "Time to first byte",
                  duration: 1890.4,
                },
                {
                  subpart: "elementRenderDelay",
                  label: "Element render delay",
                  duration: 1209.6,
                },
              ],
            },
            { type: "node", nodeLabel: "Hero heading", selector: "h1.hero" },
          ],
        },
      },
      "document-latency-insight": {
        details: { debugData: { serverResponseTime: 1850, redirectDuration: 0 } },
      },
      "total-blocking-time": { numericValue: 120 },
    },
  };
}

test("extracts the waterfall in start order with flags and markers", () => {
  const timing = extractPageTiming(lhr());
  assert.ok(timing);
  assert.deepEqual(
    timing.requests.map((r) => r.url),
    [
      "https://shop.example/",
      "https://shop.example/theme.css",
      "https://cdn.tracker.test/pixel.js",
    ],
  );
  const [doc, css, tracker] = timing.requests;
  assert.equal(doc.kind, "document");
  assert.equal(doc.endMs, 1900);
  assert.equal(css.renderBlocking, true);
  assert.equal(css.thirdParty, false);
  assert.equal(tracker.thirdParty, true);
  assert.equal(timing.totalRequests, 3);
  assert.equal(timing.totalTransferBytes, 92900);
  assert.equal(timing.marks.ttfbMs, 1890);
  assert.equal(timing.marks.lcpMs, 3100);
  assert.equal(timing.marks.domContentLoadedMs, null);
  assert.equal(timing.throttled.lcpMs, 6200);
  assert.equal(timing.serverResponseMs, 1850);
  assert.equal(timing.lcpElement, "Hero heading");
});

test("a report without network requests yields no timing", () => {
  assert.equal(extractPageTiming({ audits: {} }), null);
  assert.equal(extractPageTiming({}), null);
});

test("diagnosis names the slow server and the LCP phase first", () => {
  const timing = extractPageTiming(lhr());
  assert.ok(timing);
  const insights = diagnosePageTiming(timing);
  const titles = insights.map((i) => i.title);
  assert.ok(titles.some((t) => t.startsWith("Server takes 1.85 s")));
  assert.ok(titles.some((t) => t.includes("time to first byte")));
  assert.ok(titles.some((t) => t.startsWith("1 render-blocking file holds")));
  assert.ok(titles.some((t) => t.startsWith("1 request takes over a second")));
  assert.equal(insights[0].level, "high");
  assert.ok(!titles.some((t) => t.includes("third-party")));
});

test("resource kinds fall back to the mime type", () => {
  assert.equal(requestKind("XHR", null), "fetch");
  assert.equal(requestKind("Other", "font/woff2"), "font");
  assert.equal(requestKind(null, "image/webp"), "image");
  assert.equal(requestKind("Media", "video/mp4"), "other");
});
