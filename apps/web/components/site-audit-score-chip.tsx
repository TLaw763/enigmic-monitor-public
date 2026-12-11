import { healthLabel, resolveOverallScore } from "@/lib/audit-insights";
import {
  gradeBgClass,
  gradeColorClass,
  scoreToGrade,
} from "@/lib/audit-report";
import { cn } from "@/lib/utils";

interface SiteAuditScoreChipProps {
  meta?: Record<string, unknown> | null;
  blockerCount?: number | null;
  highCount?: number | null;
  mediumCount?: number | null;
  className?: string;
}

export function SiteAuditScoreChip({
  meta,
  blockerCount = 0,
  highCount = 0,
  mediumCount = 0,
  className,
}: SiteAuditScoreChipProps) {
  const score = resolveOverallScore({
    meta,
    blockerCount: blockerCount ?? 0,
    highCount: highCount ?? 0,
    mediumCount: mediumCount ?? 0,
    pageResults: [],
  });
  const grade = scoreToGrade(score);
  const label = healthLabel(score);

  return (
    <div
      className={cn(
        "flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-sm font-semibold tabular-nums",
        gradeBgClass(grade),
        className,
      )}
      title={`Audit score: ${score}% (${label})`}
    >
      <span className={cn("text-base leading-none", gradeColorClass(grade))}>
        {grade}
      </span>
      <span className="font-normal text-muted-foreground">·</span>
      <span>{score}%</span>
    </div>
  );
}
