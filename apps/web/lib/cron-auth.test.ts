import { test } from "node:test";
import assert from "node:assert/strict";
import { CRON_SECRET_PLACEHOLDER, isCronAuthorized } from "./cron-auth";

test("the right bearer secret is accepted", () => {
  assert.equal(isCronAuthorized("Bearer s3cret-value", "s3cret-value"), true);
});

test("a wrong, missing or malformed header is refused", () => {
  assert.equal(isCronAuthorized("Bearer nope", "s3cret-value"), false);
  assert.equal(isCronAuthorized("s3cret-value", "s3cret-value"), false);
  assert.equal(isCronAuthorized(null, "s3cret-value"), false);
});

test("with no secret configured the route stays closed", () => {
  assert.equal(isCronAuthorized("Bearer undefined", undefined), false);
  assert.equal(isCronAuthorized("Bearer ", ""), false);
  assert.equal(isCronAuthorized("Bearer", "  "), false);
});

test("the placeholder from .env.example is never accepted", () => {
  assert.equal(
    isCronAuthorized(`Bearer ${CRON_SECRET_PLACEHOLDER}`, CRON_SECRET_PLACEHOLDER),
    false,
  );
});
