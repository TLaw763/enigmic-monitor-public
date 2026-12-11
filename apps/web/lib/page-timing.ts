/**
 * Per-page load timing kept from a Lighthouse run: the request waterfall plus
 * the markers and breakdowns that explain where the load time goes.
 *
 * Waterfall times are what Chrome observed from the monitor server (no
 * throttling). Lighthouse scores apply simulated slow-4G mobile throttling, so
 * the scored FCP/LCP are kept separately under `throttled`.
 */

export type RequestKind =
  | "document"
  | "stylesheet"
  | "script"
  | "image"
  | "font"
  | "fetch"
  | "other";

export interface WaterfallRequest {
  url: string;
  kind: RequestKind;
  status: number | null;
  /** ms since navigation start: the browser decided it needs this file. */
  queuedMs: number;
  /** ms since navigation start: the request went out on the network. */
  startMs: number;
  /** ms since navigation start: the last byte arrived. */
  endMs: number;
  transferBytes: number;
  resourceBytes: number;
  priority: string | null;
  protocol: string | null;
  entity: string | null;
  thirdParty: boolean;
  renderBlocking: boolean;
}

export interface TimingPhase {
  key: string;
  label: string;
  ms: number;
}

export interface PageTiming {
  version: 1;
  requests: WaterfallRequest[];
  /** Requests seen by Lighthouse; larger than requests.length when capped. */
  totalRequests: number;
  totalTransferBytes: number;
  marks: {
    ttfbMs: number | null;
    fcpMs: number | null;
    lcpMs: number | null;
    domContentLoadedMs: number | null;
    loadMs: number | null;
  };
  throttled: { fcpMs: number | null; lcpMs: number | null };
  lcpPhases: TimingPhase[];
  lcpElement: string | null;
  mainThread: TimingPhase[];
  totalBlockingMs: number | null;
  serverResponseMs: number | null;
  redirectMs: number | null;
}

export const MAX_WATERFALL_REQUESTS = 400;
const MAX_URL_LENGTH = 300;

type Dict = Record<string, unknown>;

interface LhrLike {
  audits?: Record<string, unknown>;
}

function dict(value: unknown): Dict | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Dict)
    : null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function positive(value: unknown): number | null {
  const n = num(value);
  return n != null && n > 0 ? Math.round(n) : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function auditDetails(lhr: LhrLike, id: string): Dict | null {
  return dict(dict(lhr.audits?.[id])?.details);
}

function auditItems(lhr: LhrLike, id: string): Dict[] {
  const items = auditDetails(lhr, id)?.items;
  return Array.isArray(items)
    ? items.map(dict).filter((item): item is Dict => item != null)
    : [];
}

function auditNumeric(lhr: LhrLike, id: string): number | null {
  return num(dict(lhr.audits?.[id])?.numericValue);
}

export function requestKind(
  resourceType: string | null,
  mimeType: string | null,
): RequestKind {
  switch (resourceType) {
    case "Document":
      return "document";
    case "Stylesheet":
      return "stylesheet";
    case "Script":
      return "script";
    case "Image":
      return "image";
    case "Font":
      return "font";
    case "XHR":
    case "Fetch":
    case "EventSource":
    case "WebSocket":
      return "fetch";
  }
  const mime = mimeType ?? "";
  if (mime.startsWith("image/")) return "image";
  if (mime.includes("font")) return "font";
  if (mime.includes("javascript")) return "script";
  if (mime === "text/css") return "stylesheet";
  return "other";
}

/** Returns null when the report has no usable network-requests audit. */
export function extractPageTiming(lhr: LhrLike): PageTiming | null {
  const rawRequests = auditItems(lhr, "network-requests");
  if (rawRequests.length === 0) return null;

  const renderBlocking = new Set(
    auditItems(lhr, "render-blocking-insight")
      .map((item) => str(item.url))
      .filter((url): url is string => url != null),
  );

  const mainDocument =
    rawRequests.find((r) => r.resourceType === "Document") ?? rawRequests[0];
  const mainEntity = str(mainDocument.entity);

  const all: WaterfallRequest[] = rawRequests
    .map((r) => {
      const url = str(r.url) ?? "";
      const startMs = num(r.networkRequestTime) ?? num(r.rendererStartTime) ?? 0;
      const queuedMs = Math.min(num(r.rendererStartTime) ?? startMs, startMs);
      const endMs = Math.max(num(r.networkEndTime) ?? startMs, startMs);
      const entity = str(r.entity);
      return {
        url:
          url.length > MAX_URL_LENGTH
            ? `${url.slice(0, MAX_URL_LENGTH)}…`
            : url,
        kind: requestKind(str(r.resourceType), str(r.mimeType)),
        status: num(r.statusCode),
        queuedMs: Math.round(queuedMs),
        startMs: Math.round(startMs),
        endMs: Math.round(endMs),
        transferBytes: Math.max(0, Math.round(num(r.transferSize) ?? 0)),
        resourceBytes: Math.max(0, Math.round(num(r.resourceSize) ?? 0)),
        priority: str(r.priority),
        protocol: str(r.protocol),
        entity,
        thirdParty: !!mainEntity && !!entity && entity !== mainEntity,
        renderBlocking: renderBlocking.has(url),
      };
    })
    .filter((r) => r.url && !r.url.startsWith("data:"))
    .sort((a, b) => a.queuedMs - b.queuedMs);

  const metrics = auditItems(lhr, "metrics")[0] ?? {};

  const lcpParts = auditDetails(lhr, "lcp-breakdown-insight")?.items;
  const lcpItems = Array.isArray(lcpParts)
    ? lcpParts.map(dict).filter((item): item is Dict => item != null)
    : [];
  const lcpTable = lcpItems.find((item) => item.type === "table");
  const lcpNode = lcpItems.find((item) => item.type === "node");
  const lcpPhases: TimingPhase[] = (
    Array.isArray(lcpTable?.items) ? (lcpTable.items as unknown[]) : []
  )
    .map(dict)
    .filter((item): item is Dict => item != null)
    .map((item) => ({
      key: str(item.subpart) ?? "unknown",
      label: str(item.label) ?? str(item.subpart) ?? "Unknown",
      ms: Math.round(num(item.duration) ?? 0),
    }))
    .filter((phase) => phase.ms > 0);

  const mainThread: TimingPhase[] = auditItems(lhr, "mainthread-work-breakdown")
    .map((item) => ({
      key: str(item.group) ?? "other",
      label: str(item.groupLabel) ?? "Other",
      ms: Math.round(num(item.duration) ?? 0),
    }))
    .filter((phase) => phase.ms > 0);

  const documentLatency = dict(
    auditDetails(lhr, "document-latency-insight")?.debugData,
  );

  return {
    version: 1,
    requests: all.slice(0, MAX_WATERFALL_REQUESTS),
    totalRequests: all.length,
    totalTransferBytes: all.reduce((sum, r) => sum + r.transferBytes, 0),
    marks: {
      ttfbMs:
        lcpPhases.find((phase) => phase.key === "timeToFirstByte")?.ms ?? null,
      fcpMs: positive(metrics.observedFirstContentfulPaint),
      lcpMs: positive(metrics.observedLargestContentfulPaint),
      domContentLoadedMs: positive(metrics.observedDomContentLoaded),
      loadMs: positive(metrics.observedLoad),
    },
    throttled: {
      fcpMs: positive(metrics.firstContentfulPaint),
      lcpMs: positive(metrics.largestContentfulPaint),
    },
    lcpPhases,
    lcpElement: str(lcpNode?.nodeLabel) ?? str(lcpNode?.selector),
    mainThread,
    totalBlockingMs: positive(auditNumeric(lhr, "total-blocking-time")),
    serverResponseMs:
      positive(documentLatency?.serverResponseTime) ??
      positive(auditNumeric(lhr, "server-response-time")),
    redirectMs: positive(documentLatency?.redirectDuration),
  };
}

export type InsightLevel = "high" | "medium" | "info";

export interface TimingInsight {
  level: InsightLevel;
  title: string;
  detail: string;
}

export function formatMs(ms: number): string {
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(ms >= 10000 ? 1 : 2).replace(/\.?0+$/, "")} s`;
  }
  return `${Math.round(ms)} ms`;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${bytes} B`;
}

export function requestName(url: string): string {
  try {
    const parsed = new URL(url);
    const last = parsed.pathname.split("/").filter(Boolean).pop();
    return last ? `${last}${parsed.search}` : parsed.hostname;
  } catch {
    return url;
  }
}

const LCP_PHASE_ADVICE: Record<string, string> = {
  timeToFirstByte:
    "The server is slow to send the page itself. Look at hosting, page caching and slow plugins or database queries.",
  resourceLoadDelay:
    "The browser finds the main image late. Preload it or set fetchpriority=\"high\", and make sure it is not lazy-loaded or injected by JavaScript.",
  resourceLoadDuration:
    "The main image takes long to download. Serve a smaller, compressed (WebP/AVIF) version sized for the screen.",
  elementRenderDelay:
    "The content has arrived but cannot be shown yet. Render-blocking CSS/JavaScript or client-side rendering is holding it back.",
};

const LEVEL_ORDER: Record<InsightLevel, number> = { high: 0, medium: 1, info: 2 };

/** Plain-language pointers to where the page load time goes, worst first. */
export function diagnosePageTiming(timing: PageTiming): TimingInsight[] {
  const insights: TimingInsight[] = [];
  const { requests, marks } = timing;

  if (timing.redirectMs != null && timing.redirectMs >= 100) {
    insights.push({
      level: timing.redirectMs >= 500 ? "high" : "medium",
      title: `Redirects add ${formatMs(timing.redirectMs)} before the page starts`,
      detail:
        "Link straight to the final URL (https, www or non-www, trailing slash) so the first request is not bounced.",
    });
  }

  if (timing.serverResponseMs != null && timing.serverResponseMs >= 600) {
    insights.push({
      level: timing.serverResponseMs >= 1500 ? "high" : "medium",
      title: `Server takes ${formatMs(timing.serverResponseMs)} to respond`,
      detail:
        "Nothing else can start until the HTML arrives. Check page caching, hosting and slow server-side code.",
    });
  }

  const blocking = requests.filter((r) => r.renderBlocking);
  if (blocking.length > 0) {
    const lastEnd = Math.max(...blocking.map((r) => r.endMs));
    if (lastEnd >= 500) {
      insights.push({
        level: lastEnd >= 1500 ? "high" : "medium",
        title: `${blocking.length} render-blocking ${blocking.length === 1 ? "file holds" : "files hold"} back first paint until ${formatMs(lastEnd)}`,
        detail: `Defer, inline or trim: ${blocking
          .slice()
          .sort((a, b) => b.endMs - a.endMs)
          .slice(0, 3)
          .map((r) => requestName(r.url))
          .join(", ")}.`,
      });
    }
  }

  const lcpMs = marks.lcpMs ?? 0;
  const worstPhase = timing.lcpPhases
    .slice()
    .sort((a, b) => b.ms - a.ms)[0];
  const lcpIsSlow = lcpMs >= 2500 || (timing.throttled.lcpMs ?? 0) >= 2500;
  if (worstPhase && lcpIsSlow) {
    const total = timing.lcpPhases.reduce((sum, phase) => sum + phase.ms, 0);
    insights.push({
      level: "high",
      title: `Largest paint: ${formatMs(worstPhase.ms)} of ${formatMs(total)} is ${worstPhase.label.toLowerCase()}`,
      detail:
        LCP_PHASE_ADVICE[worstPhase.key] ??
        "This phase is the biggest part of the time to the largest paint.",
    });
  }

  const slow = requests
    .filter((r) => r.endMs - r.startMs >= 1000)
    .sort((a, b) => b.endMs - b.startMs - (a.endMs - a.startMs));
  if (slow.length > 0) {
    insights.push({
      level: slow[0].endMs - slow[0].startMs >= 3000 ? "high" : "medium",
      title: `${slow.length} ${slow.length === 1 ? "request takes" : "requests take"} over a second`,
      detail: slow
        .slice(0, 3)
        .map((r) => `${requestName(r.url)} (${formatMs(r.endMs - r.startMs)})`)
        .join(", "),
    });
  }

  const heavy = requests
    .filter((r) => r.transferBytes >= 500 * 1024)
    .sort((a, b) => b.transferBytes - a.transferBytes);
  if (heavy.length > 0 || timing.totalTransferBytes >= 3 * 1024 * 1024) {
    insights.push({
      level: timing.totalTransferBytes >= 5 * 1024 * 1024 ? "high" : "medium",
      title: `Page downloads ${formatBytes(timing.totalTransferBytes)} over ${timing.totalRequests} requests`,
      detail:
        heavy.length > 0
          ? `Largest files: ${heavy
              .slice(0, 3)
              .map((r) => `${requestName(r.url)} (${formatBytes(r.transferBytes)})`)
              .join(", ")}.`
          : "No single file dominates; the weight comes from the number of files.",
    });
  }

  if (timing.totalBlockingMs != null && timing.totalBlockingMs >= 300) {
    const top = timing.mainThread.slice().sort((a, b) => b.ms - a.ms)[0];
    insights.push({
      level: timing.totalBlockingMs >= 600 ? "high" : "medium",
      title: `JavaScript blocks the page for ${formatMs(timing.totalBlockingMs)}`,
      detail: top
        ? `Most main-thread time goes to ${top.label.toLowerCase()} (${formatMs(top.ms)}). The network can be fast and the page still feels slow.`
        : "Long tasks keep the page from responding even after files have downloaded.",
    });
  }

  const thirdParty = requests.filter((r) => r.thirdParty);
  if (thirdParty.length >= 10) {
    const bytes = thirdParty.reduce((sum, r) => sum + r.transferBytes, 0);
    const byEntity = new Map<string, number>();
    for (const r of thirdParty) {
      const key = r.entity ?? "Unknown";
      byEntity.set(key, (byEntity.get(key) ?? 0) + 1);
    }
    const top = [...byEntity.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    insights.push({
      level: thirdParty.length >= requests.length / 2 ? "medium" : "info",
      title: `${thirdParty.length} third-party requests (${formatBytes(bytes)})`,
      detail: `Mostly ${top.map(([name, count]) => `${name} (${count})`).join(", ")}.`,
    });
  }

  return insights.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
}
