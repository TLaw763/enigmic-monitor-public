import type {
  AuditCheck,
  AuditFindingInput,
  AuditPageResultInput,
  AuditReportModel,
} from "@/lib/audit-report";
import type { WordPressInventory } from "@/lib/wordpress-inventory";

export interface ExportData {
  site: {
    name: string;
    clientName: string;
    baseUrl: string;
    platform: string;
    platformLabel: string;
  };
  run: {
    id: string;
    status: string;
    finishedAt: string | null;
    createdAt: string;
    pagesChecked: number | null;
    blockerCount: number | null;
    highCount: number | null;
    mediumCount: number | null;
    discoveryMethod: string | null;
  };
  report: AuditReportModel;
  wordpressInventory: WordPressInventory | null;
  findings: AuditFindingInput[];
  pageResults: AuditPageResultInput[];
  recommendations: string[];
  failedChecks: AuditCheck[];
  brokenLinksByPage: Array<{ page: string; findings: AuditFindingInput[] }>;
}
