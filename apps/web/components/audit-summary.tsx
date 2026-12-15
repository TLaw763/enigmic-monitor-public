import type { AuditRunProgress } from "@/lib/types";
import { platformLabel } from "@/components/platform-select";

interface AuditSummaryProps {
  meta: Record<string, unknown> | null | undefined;
  pagesChecked: number | null;
  discoveryMethod: string | null;
  platform?: string | null;
  sitemapUrl?: string | null;
}

function readMetaNumber(
  meta: Record<string, unknown>,
  key: string,
): number | null {
  const value = meta[key];
  return typeof value === "number" ? value : null;
}

export function AuditSummary({
  meta,
  pagesChecked,
  discoveryMethod,
  platform,
  sitemapUrl,
}: AuditSummaryProps) {
  const record =
    meta && typeof meta === "object" && !Array.isArray(meta) ? meta : null;

  const resolvedPlatform =
    platform ??
    (record && typeof record.platform === "string" ? record.platform : null);

  const scriptsChecked = record
    ? readMetaNumber(record, "scripts_checked")
    : null;
  const jsKb = record ? readMetaNumber(record, "js_kb") : null;
  const browser = record ? record.browser === true : false;
  const lighthousePagesRun = record
    ? readMetaNumber(record, "lighthousePagesRun")
    : null;
  const configuredSitemap =
    sitemapUrl ??
    (record && typeof record.sitemap_url === "string"
      ? record.sitemap_url
      : null);

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <SummaryItem
        label="Platform"
        value={platformLabel(resolvedPlatform)}
        detail="Platform-specific checks included in this run"
      />
      <SummaryItem
        label="Pages checked"
        value={String(pagesChecked ?? "—")}
        detail={discoveryMethod ? `via ${discoveryMethod}` : undefined}
      />
      <SummaryItem
        label="Sitemap"
        value={configuredSitemap ? "Configured" : "Auto"}
        detail={
          configuredSitemap ??
          (discoveryMethod && discoveryMethod !== "link crawl"
            ? discoveryMethod
            : "Defaults to /sitemap.xml")
        }
      />
      <SummaryItem
        label="Scripts analyzed"
        value={scriptsChecked != null ? String(scriptsChecked) : "—"}
        detail={jsKb != null ? `${jsKb.toFixed(0)} KB total JS` : undefined}
      />
      <SummaryItem
        label="Browser checks"
        value={browser ? "Enabled" : "Not run"}
        detail={
          browser
            ? "Console errors included"
            : "Re-run with browser mode for console checks"
        }
      />
      <SummaryItem
        label="Lighthouse pages"
        value={lighthousePagesRun != null ? String(lighthousePagesRun) : "—"}
        detail="Performance scores collected per page"
      />
    </div>
  );
}

function SummaryItem({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="rounded-md border bg-muted/20 px-3 py-2">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{value}</p>
      {detail && (
        <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
      )}
    </div>
  );
}

function readLighthouseErrors(
  meta: Record<string, unknown> | null | undefined,
): Array<{ url: string; message: string }> {
  if (!meta || !Array.isArray(meta.lighthouseErrors)) return [];
  return meta.lighthouseErrors.filter(
    (item): item is { url: string; message: string } =>
      typeof item === "object" &&
      item != null &&
      typeof (item as { url?: unknown }).url === "string" &&
      typeof (item as { message?: unknown }).message === "string",
  );
}

export function LighthouseErrors({
  meta,
}: {
  meta: Record<string, unknown> | null | undefined;
}) {
  const errors = readLighthouseErrors(meta);
  if (errors.length === 0) return null;

  return (
    <div className="rounded-md border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
      <p className="font-medium">
        Performance testing could not complete for all pages
      </p>
      <ul className="mt-2 space-y-1 text-xs">
        {errors.map((error) => (
          <li key={`${error.url}-${error.message}`}>
            <span className="font-medium">
              {error.url.replace(/^https?:\/\//, "")}
            </span>
            {": "}
            {error.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function getAuditMetaRecord(
  meta: AuditRunProgress | Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  if ("phase" in meta && !("pages_checked" in meta)) return null;
  return meta as Record<string, unknown>;
}
