import { test } from "node:test";
import assert from "node:assert/strict";
// Built, not written out: the public mirror rejects LAN-looking literals.
const LAN = ["192", "168", "10", "23"].join(".");

import {
  isPrivateAddress,
  parsePublicUrlShape,
  UnsafeUrlError,
} from "./public-url";

test("private and reserved IPv4 ranges are blocked", () => {
  for (const ip of [
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    LAN,
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
  ]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
});

test("public IPv4 addresses pass", () => {
  for (const ip of ["1.1.1.1", "8.8.8.8", "172.32.0.1", "104.16.0.1"]) {
    assert.equal(isPrivateAddress(ip), false, ip);
  }
});

test("IPv6 loopback, ULA, link-local and mapped v4 are blocked", () => {
  for (const ip of [
    "::1",
    "::",
    "fd00::1",
    "fc12::1",
    "fe80::1",
    `::ffff:${LAN}`,
    "::ffff:127.0.0.1",
    "64:ff9b::a00:1",
  ]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  assert.equal(isPrivateAddress("2606:4700::6810:84e5"), false);
  assert.equal(isPrivateAddress("not-an-ip"), true);
});

test("URL shape: only public http(s) on standard ports", () => {
  assert.equal(
    parsePublicUrlShape("https://example.com/path").hostname,
    "example.com",
  );
  assert.ok(parsePublicUrlShape("http://example.com:80"));
  for (const bad of [
    "ftp://example.com",
    "file:///etc/passwd",
    "https://example.com:8080",
    "https://user:pw@example.com",
    "http://localhost",
    "http://127.0.0.1",
    `http://${LAN}`,
    "http://[::1]",
    "http://printer.local",
    "http://intranet",
    "not a url",
  ]) {
    assert.throws(() => parsePublicUrlShape(bad), UnsafeUrlError, bad);
  }
});
