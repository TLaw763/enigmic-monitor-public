import { parseVersionParts } from "@/lib/wordpress-version";

/** Numeric comparison of dotted versions; missing parts count as 0. */
export function compareVersions(a: string, b: string): number {
  const left = parseVersionParts(a);
  const right = parseVersionParts(b);
  const length = Math.max(left.length, right.length);

  for (let i = 0; i < length; i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  return 0;
}

export interface VersionRange {
  /** "*" or empty means no lower bound. */
  fromVersion?: string | null;
  fromInclusive?: boolean;
  /** "*" or empty means no upper bound. */
  toVersion?: string | null;
  toInclusive?: boolean;
}

function isUnbounded(version: string | null | undefined): boolean {
  return version == null || version === "" || version === "*";
}

export function versionInRange(version: string, range: VersionRange): boolean {
  if (parseVersionParts(version).length === 0) return false;

  if (!isUnbounded(range.fromVersion)) {
    const cmp = compareVersions(version, range.fromVersion!);
    if (cmp < 0 || (cmp === 0 && range.fromInclusive === false)) return false;
  }

  if (!isUnbounded(range.toVersion)) {
    const cmp = compareVersions(version, range.toVersion!);
    if (cmp > 0 || (cmp === 0 && range.toInclusive === false)) return false;
  }

  return true;
}

/** "8.3.10" -> "8.3" */
export function majorMinor(version: string): string | null {
  const [major, minor] = parseVersionParts(version);
  if (major == null || minor == null) return null;
  return `${major}.${minor}`;
}
