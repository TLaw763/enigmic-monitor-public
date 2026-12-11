export type UpdateSeverity = "none" | "patch" | "minor" | "major" | "unknown";

export function parseVersionParts(version: string): number[] {
  const match = version.match(/\d+/g);
  if (!match) return [];
  return match.map((part) => Number.parseInt(part, 10));
}

export function compareUpdateSeverity(
  current: string,
  latest: string,
): UpdateSeverity {
  const currentParts = parseVersionParts(current);
  const latestParts = parseVersionParts(latest);

  if (currentParts.length === 0 || latestParts.length === 0) {
    return "unknown";
  }

  const [currentMajor = 0, currentMinor = 0, currentPatch = 0] = currentParts;
  const [latestMajor = 0, latestMinor = 0, latestPatch = 0] = latestParts;

  if (
    latestMajor === currentMajor &&
    latestMinor === currentMinor &&
    latestPatch === currentPatch
  ) {
    return "none";
  }

  if (latestMajor !== currentMajor) {
    return "major";
  }

  if (latestMinor - currentMinor >= 2) {
    return "major";
  }

  if (latestMinor !== currentMinor) {
    return "minor";
  }

  return "patch";
}

export function updateSeverityLabel(severity: UpdateSeverity): string {
  switch (severity) {
    case "major":
      return "Major update behind";
    case "minor":
      return "Minor update available";
    case "patch":
      return "Patch update available";
    case "unknown":
      return "Update available";
    default:
      return "Up to date";
  }
}
