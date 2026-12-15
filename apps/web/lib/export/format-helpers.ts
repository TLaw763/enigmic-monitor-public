import { format } from "date-fns";
import type { CheckStatus } from "@/lib/audit-report";
import type { ExportData } from "./types";

export function formatExportDate(iso: string): string {
  return format(new Date(iso), "MMMM d, yyyy 'at' HH:mm");
}

export function checkStatusLabel(status: CheckStatus): string {
  if (status === "pass") return "Pass";
  if (status === "warn") return "Warning";
  if (status === "fail") return "Fail";
  return "N/A";
}

export function severityLabel(severity: string): string {
  if (severity === "blocker") return "Critical";
  if (severity === "high") return "High";
  return "Medium";
}

export function exportFilename(data: ExportData): string {
  const date = data.run.finishedAt ?? data.run.createdAt;
  const datePart = format(new Date(date), "yyyy-MM-dd");
  const slug = data.site.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);

  return `enigmic-audit-${slug || "report"}-${datePart}`;
}

export function stripProtocol(url: string): string {
  return url.replace(/^https?:\/\//, "");
}
