"use client";

import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import {
  diagnosePageTiming,
  formatBytes,
  formatMs,
  requestName,
  type InsightLevel,
  type PageTiming,
  type RequestKind,
  type WaterfallRequest,
} from "@/lib/page-timing";

interface TimingPage {
  url: string;
  data: PageTiming;
}

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; pages: TimingPage[] };

type SortKey = "start" | "duration" | "size";

const KINDS: Array<{ kind: RequestKind; label: string; color: string }> = [
  { kind: "document", label: "HTML", color: "var(--series-1)" },
  { kind: "script", label: "JS", color: "var(--series-2)" },
  { kind: "stylesheet", label: "CSS", color: "var(--series-3)" },
  { kind: "image", label: "Image", color: "var(--series-4)" },
  { kind: "font", label: "Font", color: "var(--series-5)" },
  { kind: "fetch", label: "XHR", color: "var(--series-6)" },
  { kind: "other", label: "Other", color: "var(--series-7)" },
];

const KIND_META = Object.fromEntries(KINDS.map((k) => [k.kind, k])) as Record<
  RequestKind,
  (typeof KINDS)[number]
>;

const LCP_PHASE_ORDER = [
  "timeToFirstByte",
  "resourceLoadDelay",
  "resourceLoadDuration",
  "elementRenderDelay",
];

const ROW_GRID =
  "grid grid-cols-[minmax(0,15rem)_3.5rem_4.5rem_4.5rem_minmax(14rem,1fr)] items-center gap-x-3";

function insightClass(level: InsightLevel): string {
  if (level === "high") return "border-danger/20 bg-danger-soft";
  if (level === "medium") return "border-warning/20 bg-warning-soft";
  return "border-border bg-muted/40";
}

function insightTag(level: InsightLevel): string {
  if (level === "high") return "Major";
  if (level === "medium") return "Worth fixing";
  return "Note";
}

function niceStep(rangeMs: number): number {
  const rough = rangeMs / 5;
  const power = 10 ** Math.floor(Math.log10(Math.max(rough, 1)));
  const unit = rough / power;
  return (unit >= 5 ? 5 : unit >= 2 ? 2 : 1) * power;
}

function pct(ms: number, rangeMs: number): string {
  return `${Math.min(100, Math.max(0, (ms / rangeMs) * 100))}%`;
}

function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-md border px-3 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-base font-semibold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function LcpPhases({ timing }: { timing: PageTiming }) {
  const phases = timing.lcpPhases
    .slice()
    .sort(
      (a, b) => LCP_PHASE_ORDER.indexOf(a.key) - LCP_PHASE_ORDER.indexOf(b.key),
    );
  const total = phases.reduce((sum, phase) => sum + phase.ms, 0);
  if (phases.length === 0 || total <= 0) return null;

  const color = (key: string) =>
    `var(--series-${Math.max(0, LCP_PHASE_ORDER.indexOf(key)) + 1})`;

  return (
    <div>
      <h4 className="text-sm font-semibold">
        Time to the largest paint ({formatMs(total)})
      </h4>
      {timing.lcpElement && (
        <p
          className="mt-0.5 truncate text-xs text-muted-foreground"
          title={timing.lcpElement}
        >
          Largest element: {timing.lcpElement}
        </p>
      )}
      <div className="mt-2 flex h-3 gap-0.5" aria-hidden>
        {phases.map((phase) => (
          <div
            key={phase.key}
            className="rounded-sm"
            style={{
              width: `${(phase.ms / total) * 100}%`,
              minWidth: 2,
              background: color(phase.key),
            }}
            title={`${phase.label}: ${formatMs(phase.ms)}`}
          />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {phases.map((phase) => (
          <li key={phase.key} className="flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-sm"
              style={{ background: color(phase.key) }}
              aria-hidden
            />
            <span className="text-muted-foreground">{phase.label}</span>
            <span className="font-medium tabular-nums">
              {formatMs(phase.ms)} · {Math.round((phase.ms / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface Marker {
  key: string;
  label: string;
  ms: number;
  lineClass: string;
}

function buildMarkers(timing: PageTiming): Marker[] {
  const { marks } = timing;
  const candidates: Array<Omit<Marker, "ms"> & { ms: number | null }> = [
    {
      key: "fcp",
      label: "First paint",
      ms: marks.fcpMs,
      lineClass: "border-l border-dashed border-foreground/60",
    },
    {
      key: "lcp",
      label: "Largest paint",
      ms: marks.lcpMs,
      lineClass: "border-l-2 border-solid border-foreground/70",
    },
    {
      key: "load",
      label: "Page load",
      ms: marks.loadMs,
      lineClass: "border-l-2 border-dotted border-foreground/60",
    },
  ];
  return candidates.filter((m): m is Marker => m.ms != null);
}

function RequestRow({
  request,
  rangeMs,
  markers,
  expanded,
  onToggle,
}: {
  request: WaterfallRequest;
  rangeMs: number;
  markers: Marker[];
  expanded: boolean;
  onToggle: () => void;
}) {
  const meta = KIND_META[request.kind];
  const duration = request.endMs - request.startMs;
  const offRange = request.queuedMs >= rangeMs;
  const failed = request.status != null && request.status >= 400;
  let host = "";
  try {
    host = new URL(request.url).hostname;
  } catch {
    // keep empty
  }

  return (
    <li className="border-t first:border-t-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        title={`${request.url}\nStarts ${formatMs(request.startMs)} · takes ${formatMs(duration)} · ${formatBytes(request.transferBytes)}`}
        className={cn(
          ROW_GRID,
          "w-full px-3 py-1 text-left text-xs hover:bg-muted/50",
          expanded && "bg-muted/50",
        )}
      >
        <span className="min-w-0">
          <span className="block truncate font-medium">
            {requestName(request.url)}
          </span>
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="truncate">{host}</span>
            {request.thirdParty && (
              <span className="shrink-0 rounded border px-1 text-[10px] leading-4">
                3rd party
              </span>
            )}
            {request.renderBlocking && (
              <span className="shrink-0 rounded border border-warning/30 bg-warning-soft px-1 text-[10px] leading-4 text-warning">
                blocking
              </span>
            )}
            {failed && (
              <span className="shrink-0 rounded border border-danger/30 bg-danger-soft px-1 text-[10px] leading-4 text-danger">
                {request.status}
              </span>
            )}
          </span>
        </span>
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-sm"
            style={{ background: meta.color }}
            aria-hidden
          />
          {meta.label}
        </span>
        <span className="text-right tabular-nums text-muted-foreground">
          {formatBytes(request.transferBytes)}
        </span>
        <span className="text-right font-medium tabular-nums">
          {formatMs(duration)}
        </span>
        <span className="relative block h-6 overflow-hidden">
          {markers.map((marker) =>
            marker.ms <= rangeMs ? (
              <span
                key={marker.key}
                className={cn("absolute inset-y-0", marker.lineClass)}
                style={{ left: pct(marker.ms, rangeMs) }}
                aria-hidden
              />
            ) : null,
          )}
          {offRange ? (
            <span className="absolute inset-y-0 right-0 flex items-center text-muted-foreground">
              starts at {formatMs(request.startMs)} →
            </span>
          ) : (
            <>
              <span
                className="absolute top-1/2 h-0.5 -translate-y-1/2 opacity-50"
                style={{
                  left: pct(request.queuedMs, rangeMs),
                  width: pct(request.startMs - request.queuedMs, rangeMs),
                  background: meta.color,
                }}
                aria-hidden
              />
              <span
                className="absolute top-1/2 h-2.5 -translate-y-1/2 rounded-sm"
                style={{
                  left: pct(request.startMs, rangeMs),
                  width: pct(duration, rangeMs),
                  minWidth: 3,
                  background: meta.color,
                }}
                aria-hidden
              />
            </>
          )}
        </span>
      </button>
      {expanded && (
        <dl className="grid gap-x-6 gap-y-1 bg-muted/30 px-3 py-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2 lg:col-span-4">
            <dt className="text-muted-foreground">URL</dt>
            <dd className="break-all">{request.url}</dd>
          </div>
          <Detail label="Waited in queue">
            {formatMs(request.startMs - request.queuedMs)}
          </Detail>
          <Detail label="Request sent at">{formatMs(request.startMs)}</Detail>
          <Detail label="Finished at">{formatMs(request.endMs)}</Detail>
          <Detail label="Status">{request.status ?? "—"}</Detail>
          <Detail label="Transferred">
            {formatBytes(request.transferBytes)}
            {request.resourceBytes > request.transferBytes
              ? ` (${formatBytes(request.resourceBytes)} unpacked)`
              : ""}
          </Detail>
          <Detail label="Priority">{request.priority ?? "—"}</Detail>
          <Detail label="Protocol">{request.protocol ?? "—"}</Detail>
          <Detail label="Served by">{request.entity ?? "—"}</Detail>
        </dl>
      )}
    </li>
  );
}

function Detail({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

function Waterfall({ timing }: { timing: PageTiming }) {
  const [kind, setKind] = useState<RequestKind | "all">("all");
  const [sort, setSort] = useState<SortKey>("start");
  const [fullRange, setFullRange] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const markers = useMemo(() => buildMarkers(timing), [timing]);

  const lastEnd = Math.max(1, ...timing.requests.map((r) => r.endMs));
  const loadRange =
    Math.max(0, ...markers.map((marker) => marker.ms)) * 1.15 || lastEnd;
  const hasLongTail = lastEnd > loadRange * 1.3;
  const rangeMs = hasLongTail && !fullRange ? loadRange : lastEnd * 1.02;

  const counts = useMemo(() => {
    const map = new Map<RequestKind, number>();
    for (const r of timing.requests) map.set(r.kind, (map.get(r.kind) ?? 0) + 1);
    return map;
  }, [timing]);

  const rows = useMemo(() => {
    const filtered = timing.requests
      .map((request, index) => ({ request, id: `${index}` }))
      .filter(({ request }) => kind === "all" || request.kind === kind);
    if (sort === "duration") {
      filtered.sort(
        (a, b) =>
          b.request.endMs -
          b.request.startMs -
          (a.request.endMs - a.request.startMs),
      );
    } else if (sort === "size") {
      filtered.sort(
        (a, b) => b.request.transferBytes - a.request.transferBytes,
      );
    }
    return filtered;
  }, [timing, kind, sort]);

  const step = niceStep(rangeMs);
  const ticks: number[] = [];
  for (let t = 0; t <= rangeMs * 0.94; t += step) ticks.push(t);

  const chip = (active: boolean) =>
    cn(
      "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs",
      active
        ? "border-foreground/40 bg-muted font-medium"
        : "text-muted-foreground hover:bg-muted/50",
    );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            className={chip(kind === "all")}
            aria-pressed={kind === "all"}
            onClick={() => setKind("all")}
          >
            All {timing.requests.length}
          </button>
          {KINDS.filter((k) => counts.has(k.kind)).map((k) => (
            <button
              key={k.kind}
              type="button"
              className={chip(kind === k.kind)}
              aria-pressed={kind === k.kind}
              onClick={() => setKind(kind === k.kind ? "all" : k.kind)}
            >
              <span
                className="h-2.5 w-2.5 rounded-sm"
                style={{ background: k.color }}
                aria-hidden
              />
              {k.label} {counts.get(k.kind)}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 text-xs">
          {hasLongTail && (
            <label className="flex items-center gap-1.5 text-muted-foreground">
              <input
                type="checkbox"
                checked={fullRange}
                onChange={(event) => setFullRange(event.target.checked)}
              />
              Show activity after page load
            </label>
          )}
          <label className="flex items-center gap-1.5 text-muted-foreground">
            Sort
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as SortKey)}
              className="rounded-md border bg-background px-2 py-1 text-foreground"
            >
              <option value="start">Load order</option>
              <option value="duration">Slowest first</option>
              <option value="size">Largest first</option>
            </select>
          </label>
        </div>
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {markers.map((marker) => (
          <li key={marker.key} className="flex items-center gap-1.5">
            <span className={cn("h-3.5", marker.lineClass)} aria-hidden />
            {marker.label}
            <span className="font-medium tabular-nums text-foreground">
              {formatMs(marker.ms)}
            </span>
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-foreground/40" aria-hidden />
          waiting in queue
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-4 rounded-sm bg-foreground/60" aria-hidden />
          request and download
        </li>
      </ul>

      <div className="overflow-x-auto rounded-md border">
        <div className="min-w-[760px]">
          <div
            className={cn(
              ROW_GRID,
              "border-b bg-muted/50 px-3 py-2 text-xs uppercase tracking-wide text-muted-foreground",
            )}
          >
            <span>Request</span>
            <span>Type</span>
            <span className="text-right">Size</span>
            <span className="text-right">Time</span>
            <span className="relative block h-4 normal-case">
              {ticks.map((tick) => (
                <span
                  key={tick}
                  className="absolute whitespace-nowrap tabular-nums"
                  style={{ left: pct(tick, rangeMs) }}
                >
                  {tick === 0 ? "0" : formatMs(tick)}
                </span>
              ))}
            </span>
          </div>
          <ul className="max-h-[32rem] overflow-y-auto">
            {rows.map(({ request, id }) => (
              <RequestRow
                key={id}
                request={request}
                rangeMs={rangeMs}
                markers={markers}
                expanded={expanded === id}
                onToggle={() => setExpanded(expanded === id ? null : id)}
              />
            ))}
          </ul>
        </div>
      </div>
      {timing.totalRequests > timing.requests.length && (
        <p className="text-xs text-muted-foreground">
          Showing the first {timing.requests.length} of {timing.totalRequests}{" "}
          requests.
        </p>
      )}
    </div>
  );
}

export function PageTimingView({ timing }: { timing: PageTiming }) {
  const insights = useMemo(() => diagnosePageTiming(timing), [timing]);
  const { marks } = timing;
  const value = (ms: number | null) => (ms != null ? formatMs(ms) : "—");

  return (
    <div className="space-y-5">
      <div>
        <h4 className="text-sm font-semibold">Where the time goes</h4>
        {insights.length === 0 ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Nothing stands out in this load. Check the waterfall below for
            individual requests.
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {insights.map((insight) => (
              <li
                key={insight.title}
                className={cn(
                  "rounded-md border px-3 py-2 text-sm",
                  insightClass(insight.level),
                )}
              >
                <p className="font-medium">
                  <span className="mr-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {insightTag(insight.level)}
                  </span>
                  {insight.title}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {insight.detail}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Server response" value={value(timing.serverResponseMs)} />
        <Stat
          label="First paint"
          value={value(marks.fcpMs)}
          hint={
            timing.throttled.fcpMs != null
              ? `${formatMs(timing.throttled.fcpMs)} in the Lighthouse score`
              : undefined
          }
        />
        <Stat
          label="Largest paint"
          value={value(marks.lcpMs)}
          hint={
            timing.throttled.lcpMs != null
              ? `${formatMs(timing.throttled.lcpMs)} in the Lighthouse score`
              : undefined
          }
        />
        <Stat label="Page load" value={value(marks.loadMs)} />
        <Stat label="Script blocking" value={value(timing.totalBlockingMs)} />
        <Stat
          label="Requests"
          value={`${timing.totalRequests}`}
          hint={formatBytes(timing.totalTransferBytes)}
        />
      </div>

      <LcpPhases timing={timing} />

      <Waterfall timing={timing} />

      <p className="text-xs text-muted-foreground">
        Times are what Chrome measured loading the page from the monitor
        server. The Lighthouse score re-calculates paint times for a simulated
        slow mobile connection, so its figures differ; use this view to see
        which requests and phases cause the delay.
      </p>
    </div>
  );
}

/** Mount with key={runId} so switching runs starts from the loading state. */
export function PageLoadWaterfall({ runId }: { runId: string }) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [selectedUrl, setSelectedUrl] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/runs/${runId}/timings`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Request failed (${response.status})`);
        const body = (await response.json()) as { pages?: TimingPage[] };
        setState({ status: "ready", pages: body.pages ?? [] });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          message: error instanceof Error ? error.message : "Request failed",
        });
      });
    return () => controller.abort();
  }, [runId]);

  const pages = state.status === "ready" ? state.pages : [];
  const page = pages.find((p) => p.url === selectedUrl) ?? pages[0];

  return (
    <section className="rounded-lg border px-4 py-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Page load waterfall</h3>
          <p className="text-xs text-muted-foreground">
            Every request the page makes, in order, and what holds up the load
          </p>
        </div>
        {pages.length > 1 && page && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Page
            <select
              value={page.url}
              onChange={(event) => setSelectedUrl(event.target.value)}
              className="max-w-[18rem] rounded-md border bg-background px-2 py-1 text-foreground"
            >
              {pages.map((p) => (
                <option key={p.url} value={p.url}>
                  {p.url.replace(/^https?:\/\//, "")}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="mt-4">
        {state.status === "loading" && (
          <p className="text-sm text-muted-foreground">Loading waterfall…</p>
        )}
        {state.status === "error" && (
          <p className="text-sm text-danger">
            Could not load the waterfall: {state.message}
          </p>
        )}
        {state.status === "ready" && !page && (
          <p className="text-sm text-muted-foreground">
            No waterfall was recorded for this audit. Run a new audit to capture
            one; waterfalls are kept for each site’s 10 most recent audits.
          </p>
        )}
        {page && <PageTimingView key={page.url} timing={page.data} />}
      </div>
    </section>
  );
}
