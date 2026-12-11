import { timingSafeEqual } from "node:crypto";

/** The value `.env.example` ships with. It is in the source, so it is not a secret. */
export const CRON_SECRET_PLACEHOLDER = "change-me-in-production";

/**
 * `/api/cron` skips sign-in, so the bearer secret is its only guard. With no
 * secret set, or with the placeholder still in place, the route stays closed.
 */
export function isCronAuthorized(
  authorization: string | null,
  secret: string | undefined,
): boolean {
  const expected = secret?.trim();
  if (!expected || expected === CRON_SECRET_PLACEHOLDER) return false;
  if (!authorization) return false;

  const given = Buffer.from(authorization);
  const wanted = Buffer.from(`Bearer ${expected}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}
