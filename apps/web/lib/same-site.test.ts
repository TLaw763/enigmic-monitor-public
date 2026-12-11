import { test } from "node:test";
import assert from "node:assert/strict";
import { isSameSite } from "./same-site";

test("same host, www and path changes are the same site", () => {
  assert.equal(isSameSite("https://example.com", "https://example.com/wp-json/x"), true);
  assert.equal(isSameSite("https://example.com", "https://www.example.com/"), true);
  assert.equal(isSameSite("https://WWW.Example.com", "https://example.com"), true);
});

test("an upgrade to https is the same site, a downgrade is not", () => {
  assert.equal(isSameSite("http://example.com", "https://example.com"), true);
  assert.equal(isSameSite("https://example.com", "http://example.com"), false);
});

test("another host, a subdomain or a lookalike is a different site", () => {
  assert.equal(isSameSite("https://example.com", "https://evil.test"), false);
  assert.equal(isSameSite("https://example.com", "https://staging.example.com"), false);
  assert.equal(isSameSite("https://example.com", "https://example.com.evil.test"), false);
  assert.equal(isSameSite("https://example.com", "https://evil.test/?example.com"), false);
});

test("non-web schemes and unparseable URLs never match", () => {
  assert.equal(isSameSite("https://example.com", "ftp://example.com"), false);
  assert.equal(isSameSite("https://example.com", "not a url"), false);
  assert.equal(isSameSite("", "https://example.com"), false);
});
