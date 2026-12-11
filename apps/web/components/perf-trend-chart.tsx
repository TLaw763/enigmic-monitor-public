"use client";

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { format } from "date-fns";
import { chartTick, chartTooltipProps } from "@/lib/chart-theme";

interface PerfTrendChartProps {
  data: {
    date: string;
    overallScore: number;
    grade?: string;
  }[];
}

export function PerfTrendChart({ data }: PerfTrendChartProps) {
  if (data.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No audit scores yet. Run an audit to track your site grade over time.
      </p>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={280}>
      <LineChart data={data}>
        <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
        <XAxis
          dataKey="date"
          tick={chartTick}
          tickFormatter={(v) => format(new Date(v), "MMM d")}
        />
        <YAxis domain={[0, 100]} tick={chartTick} />
        <Tooltip
          {...chartTooltipProps}
          labelFormatter={(v) => format(new Date(v as string), "MMM d, yyyy")}
          formatter={(value, _name, item) => {
            const grade = item.payload.grade;
            return [`${value}%${grade ? ` (${grade})` : ""}`, "Audit score"];
          }}
        />
        <Line
          type="monotone"
          dataKey="overallScore"
          name="Audit score"
          stroke="var(--primary)"
          strokeWidth={2}
          dot={{ r: 4 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
