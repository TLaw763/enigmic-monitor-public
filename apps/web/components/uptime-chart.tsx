"use client";

import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { format } from "date-fns";
import { chartTick, chartTooltipProps } from "@/lib/chart-theme";

interface UptimeChartProps {
  data: { date: string; up: number; responseMs: number | null }[];
}

export function UptimeChart({ data }: UptimeChartProps) {
  if (data.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No uptime data yet. Scheduled checks will appear here.
      </p>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={200}>
      <AreaChart data={data}>
        <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
        <XAxis
          dataKey="date"
          tick={chartTick}
          tickFormatter={(v) => format(new Date(v), "MMM d HH:mm")}
        />
        <YAxis
          yAxisId="up"
          domain={[0, 1]}
          ticks={[0, 1]}
          tickFormatter={(v) => (v === 1 ? "Up" : "Down")}
          tick={chartTick}
        />
        <Tooltip
          {...chartTooltipProps}
          labelFormatter={(v) =>
            format(new Date(v as string), "MMM d, yyyy HH:mm")
          }
          formatter={(value, name) => {
            if (name === "up") return [value === 1 ? "Up" : "Down", "Status"];
            return [value, "Response (ms)"];
          }}
        />
        <Area
          yAxisId="up"
          type="stepAfter"
          dataKey="up"
          stroke="var(--primary)"
          fill="var(--primary)"
          fillOpacity={0.2}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
