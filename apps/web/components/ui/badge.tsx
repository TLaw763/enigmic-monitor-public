import * as React from "react";
import { cn } from "@/lib/utils";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "blocker" | "high" | "medium" | "success" | "outline";
}

function Badge({ className, variant = "default", ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors",
        {
          default: "border-transparent bg-primary text-primary-foreground",
          blocker: "border-blocker/30 bg-blocker-soft text-blocker",
          high: "border-high/30 bg-high-soft text-high",
          medium: "border-medium/30 bg-medium-soft text-medium",
          success: "border-success/30 bg-success-soft text-success",
          outline: "text-foreground",
        }[variant],
        className,
      )}
      {...props}
    />
  );
}

export { Badge };
