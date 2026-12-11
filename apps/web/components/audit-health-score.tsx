import { Badge } from "@/components/ui/badge";
import { healthLabel, resolveOverallScore } from "@/lib/audit-insights";

interface AuditHealthScoreProps {
  meta?: Record<string, unknown> | null;
  blockerCount: number;
  highCount: number;
  mediumCount: number;
  pageResults: Array<{
    perfScore: number | null;
    a11yScore: number | null;
    seoScore: number | null;
  }>;
}

function scoreVariant(
  score: number,
): "success" | "medium" | "high" | "blocker" {
  if (score >= 90) return "success";
  if (score >= 75) return "medium";
  if (score >= 50) return "high";
  return "blocker";
}

export function AuditHealthScore({
  meta,
  blockerCount,
  highCount,
  mediumCount,
  pageResults,
}: AuditHealthScoreProps) {
  const score = resolveOverallScore({
    meta,
    blockerCount,
    highCount,
    mediumCount,
    pageResults,
  });
  const label = healthLabel(score);

  return (
    <div className="flex items-center gap-4 rounded-md border bg-muted/20 p-4">
      <div
        className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-4 border-primary/20 bg-background text-xl font-semibold tabular-nums"
        aria-label={`Health score ${score}`}
      >
        {score}
      </div>
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <p className="font-semibold">Site health</p>
          <Badge variant={scoreVariant(score)}>{label}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          Based on {blockerCount} blockers, {highCount} high, {mediumCount}{" "}
          medium findings
          {pageResults.length > 0
            ? ` and Lighthouse scores across ${pageResults.length} page(s)`
            : ""}
          .
        </p>
      </div>
    </div>
  );
}
