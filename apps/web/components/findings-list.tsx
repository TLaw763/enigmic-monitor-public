"use client";

import { useMemo, useState } from "react";
import { cn, severityColor } from "@/lib/utils";

export interface FindingItem {
  id?: string;
  code?: string;
  severity: string;
  title: string;
  detail?: string | null;
  url?: string | null;
}

interface FindingsListProps {
  findings: FindingItem[];
}

type Filter = "all" | "blocker" | "high" | "medium";

export function FindingsList({ findings }: FindingsListProps) {
  const [filter, setFilter] = useState<Filter>("all");

  const grouped = useMemo(
    () => ({
      blocker: findings.filter((f) => f.severity === "blocker"),
      high: findings.filter((f) => f.severity === "high"),
      medium: findings.filter((f) => f.severity === "medium"),
    }),
    [findings],
  );

  const visible =
    filter === "all" ? findings : grouped[filter as keyof typeof grouped];

  if (findings.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No issues found in this run.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["all", findings.length],
            ["blocker", grouped.blocker.length],
            ["high", grouped.high.length],
            ["medium", grouped.medium.length],
          ] as const
        ).map(([key, count]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium capitalize transition-colors",
              filter === key
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border text-muted-foreground hover:bg-accent",
              count === 0 && key !== "all" && "opacity-50",
            )}
            disabled={count === 0 && key !== "all"}
          >
            {key} ({count})
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No findings in this category.
        </p>
      ) : (
        <ul className="space-y-2">
          {visible.map((finding, index) => (
            <li
              key={finding.id ?? `${finding.code}-${index}-${finding.title}`}
              className={cn(
                "rounded-md border p-3 text-sm",
                severityColor(finding.severity),
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium">{finding.title}</p>
                {finding.code && (
                  <span className="rounded bg-background/60 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide opacity-80">
                    {finding.code}
                  </span>
                )}
              </div>
              {finding.url && (
                <p className="mt-1 truncate text-xs opacity-80">
                  {finding.url}
                </p>
              )}
              {finding.detail && (
                <p className="mt-1 whitespace-pre-wrap text-xs opacity-90">
                  {finding.detail}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
