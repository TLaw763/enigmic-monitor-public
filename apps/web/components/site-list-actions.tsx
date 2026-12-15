"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RunAuditButton } from "@/components/run-audit-button";

interface SiteListActionsProps {
  siteId: string;
  latestCompletedRunId: string | null;
  canRun?: boolean;
}

export function SiteListActions({
  siteId,
  latestCompletedRunId,
  canRun = true,
}: SiteListActionsProps) {
  return (
    <div className="flex shrink-0 gap-2">
      {canRun ? (
        <RunAuditButton
          siteId={siteId}
          size="sm"
          variant="outline"
          label="Run audit"
          loadingLabel="Queueing..."
        />
      ) : null}
      {latestCompletedRunId ? (
        <Button variant="outline" size="sm" asChild>
          <a
            href={`/api/runs/${latestCompletedRunId}/export?format=pdf`}
            download
          >
            <Download className="mr-1.5 h-4 w-4" />
            Export PDF
          </a>
        </Button>
      ) : (
        <Button
          variant="outline"
          size="sm"
          disabled
          title="No completed audit yet"
        >
          <Download className="mr-1.5 h-4 w-4" />
          Export PDF
        </Button>
      )}
    </div>
  );
}
