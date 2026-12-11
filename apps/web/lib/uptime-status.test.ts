import { test } from "node:test";
import assert from "node:assert/strict";
import { isUpStatus } from "./workers/uptime-worker";

const res = (status: number) => new Response(null, { status });

test("a site root counts 4xx as up and 5xx as down", () => {
  assert.equal(isUpStatus("https://example.com", res(200)), true);
  assert.equal(isUpStatus("https://example.com/", res(403)), true);
  assert.equal(isUpStatus("https://example.com", res(502)), false);
});

test("an endpoint URL must answer 2xx", () => {
  const api = "https://comp.enigmic.co.za/api/bff/v1/public/events";
  assert.equal(isUpStatus(api, res(200)), true);
  assert.equal(isUpStatus(api, res(403)), false);
  assert.equal(isUpStatus("https://api-dev.enigmic.co.za/health", res(404)), false);
});
