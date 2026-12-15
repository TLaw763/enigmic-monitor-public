"use client";

import { Download, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ExportReportButtonsProps {
  runId: string;
  size?: "default" | "sm" | "lg" | "icon";
  /** Short labels for tight layouts (e.g. audit history rows). */
  compact?: boolean;
}

export function ExportReportButtons({
  runId,
  size = "sm",
  compact = false,
}: ExportReportButtonsProps) {
  return (
    <div
      className="flex flex-wrap gap-2"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <Button variant="outline" size={compact ? "sm" : size} asChild>
        <a
          href={`/api/runs/${runId}/export?format=pdf`}
          download
          title="Export as PDF"
        >
          {!compact && <Download className="mr-1.5 h-4 w-4" />}
          {compact ? "PDF" : "Export PDF"}
        </a>
      </Button>
      <Button variant="outline" size={compact ? "sm" : size} asChild>
        <a
          href={`/api/runs/${runId}/export?format=docx`}
          download
          title="Export as DOCX"
        >
          {!compact && <FileText className="mr-1.5 h-4 w-4" />}
          {compact ? "DOCX" : "Export DOCX"}
        </a>
      </Button>
    </div>
  );
}
