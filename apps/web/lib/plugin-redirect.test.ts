import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { checkWordPressPluginHealth } from "./workers/wordpress-audit-worker";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

type Call = { url: string; key: string | undefined };

function stubFetch(responses: Response[]): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url: String(input), key: headers["X-Enigmic-Audit-Key"] });
    assert.equal(init?.redirect, "manual");
    const next = responses.shift();
    assert.ok(next, "unexpected extra request");
    return next;
  }) as typeof fetch;
  return calls;
}

const redirect = (location: string) =>
  new Response(null, { status: 302, headers: { location } });
const ok = () =>
  new Response(JSON.stringify({ installed: true, version: "1.0.0" }), { status: 200 });

test("a redirect within the site is followed with the key", async () => {
  const calls = stubFetch([
    redirect("https://www.example.com/wp-json/enigmic/v1/health"),
    ok(),
  ]);
  const health = await checkWordPressPluginHealth("https://example.com", "the-key");
  assert.equal(health.ok, true);
  assert.deepEqual(
    calls.map((c) => c.url),
    [
      "https://example.com/wp-json/enigmic/v1/health",
      "https://www.example.com/wp-json/enigmic/v1/health",
    ],
  );
});

test("a redirect to another host is refused and the key is not sent there", async () => {
  const calls = stubFetch([redirect("https://evil.test/collect")]);
  await assert.rejects(
    checkWordPressPluginHealth("https://example.com", "the-key"),
    /redirected to another site \(evil\.test\)/,
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://example.com/wp-json/enigmic/v1/health");
});

test("a redirect loop stops", async () => {
  const loop = Array.from({ length: 10 }, () => redirect("/wp-json/enigmic/v1/health"));
  const calls = stubFetch(loop);
  await assert.rejects(
    checkWordPressPluginHealth("https://example.com", "the-key"),
    /too many times/,
  );
  assert.equal(calls.length, 6);
});
