import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import type { LighthouseResult } from "@/lib/types";
import { extractPageTiming } from "@/lib/page-timing";
import { isDemoMode } from "@/lib/demo/config";
import { assertPublicUrl } from "@/lib/demo/public-url";

const lighthouseScript = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "lighthouse-cli.mjs",
);

export function normalizeLighthouseUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:") {
      parsed.protocol = "https:";
      return parsed.toString().replace(/\/$/, "") || parsed.origin;
    }
    return url.replace(/\/$/, "") || parsed.origin;
  } catch {
    return url;
  }
}

function parseLighthouseReport(
  lhr: {
    categories: Record<string, { score?: number | null }>;
    audits: Record<string, { numericValue?: number; details?: unknown }>;
    requestedUrl?: string;
    finalUrl?: string;
  },
  fallbackUrl: string,
): LighthouseResult {
  const { categories, audits } = lhr;

  return {
    url: lhr.finalUrl ?? lhr.requestedUrl ?? fallbackUrl,
    perfScore: Math.round((categories.performance?.score ?? 0) * 100),
    a11yScore: Math.round((categories.accessibility?.score ?? 0) * 100),
    seoScore: Math.round((categories.seo?.score ?? 0) * 100),
    bestPracticesScore: Math.round(
      (categories["best-practices"]?.score ?? 0) * 100,
    ),
    lcpMs: Math.round(audits["largest-contentful-paint"]?.numericValue ?? 0),
    inpMs: Math.round(audits["interaction-to-next-paint"]?.numericValue ?? 0),
    cls: audits["cumulative-layout-shift"]?.numericValue ?? 0,
    timing: extractPageTiming(lhr),
  };
}

function runLighthouseCli(url: string): Promise<LighthouseResult> {
  const targetUrl = normalizeLighthouseUrl(url);

  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [lighthouseScript, targetUrl], {
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    proc.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    proc.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `Lighthouse exited with code ${code}`));
        return;
      }

      const jsonStart = stdout.indexOf("{");
      if (jsonStart === -1) {
        reject(new Error(stderr.trim() || "Lighthouse returned no JSON output"));
        return;
      }

      try {
        const lhr = JSON.parse(stdout.slice(jsonStart)) as Parameters<
          typeof parseLighthouseReport
        >[0];
        resolve(parseLighthouseReport(lhr, targetUrl));
      } catch {
        reject(new Error("Failed to parse Lighthouse JSON output"));
      }
    });

    proc.on("error", (err) => {
      reject(new Error(`Failed to start Lighthouse: ${err.message}`));
    });
  });
}

export async function runLighthouse(url: string): Promise<LighthouseResult> {
  return runLighthouseCli(url);
}

export interface LighthouseBatchResult {
  results: LighthouseResult[];
  errors: Array<{ url: string; message: string }>;
}

export async function runLighthouseBatch(
  urls: string[],
  onProgress?: (current: number, total: number, url: string) => void,
): Promise<LighthouseBatchResult> {
  const results: LighthouseResult[] = [];
  const errors: Array<{ url: string; message: string }> = [];

  for (let index = 0; index < urls.length; index++) {
    const url = urls[index];
    onProgress?.(index + 1, urls.length, url);
    try {
      if (isDemoMode()) await assertPublicUrl(url);
      const result = await runLighthouse(url);
      // Demo: a visitor page can redirect Chrome anywhere. Keep nothing from
      // a page that ended up on a private address.
      if (isDemoMode()) await assertPublicUrl(result.url);
      results.push(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`Lighthouse failed for ${url}:`, message);
      errors.push({ url, message });
    }
  }

  return { results, errors };
}
