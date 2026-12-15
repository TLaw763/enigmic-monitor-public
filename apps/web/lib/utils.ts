import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname + (parsed.pathname !== "/" ? parsed.pathname : "");
  } catch {
    return url;
  }
}

export function severityLabel(severity: string): string {
  return severity.charAt(0).toUpperCase() + severity.slice(1);
}

export function severityColor(severity: string): string {
  switch (severity) {
    case "blocker":
      return "bg-blocker/15 text-blocker border-blocker/30";
    case "high":
      return "bg-high/15 text-high border-high/30";
    case "medium":
      return "bg-medium/15 text-medium border-medium/30";
    default:
      return "bg-muted text-muted-foreground";
  }
}

export function uptimePercent(checks: { isUp: boolean }[]): number {
  if (checks.length === 0) return 100;
  const up = checks.filter((c) => c.isUp).length;
  return Math.round((up / checks.length) * 100);
}

export function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) return `${seconds}s`;
  return `${minutes}m ${seconds.toString().padStart(2, "0")}s`;
}

export function formatUrlShort(url: string): string {
  try {
    const parsed = new URL(url);
    const path =
      parsed.pathname === "/" ? "" : parsed.pathname + parsed.search;
    return parsed.hostname + path;
  } catch {
    return url;
  }
}
