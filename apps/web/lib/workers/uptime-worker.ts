import tls from "tls";
import type { UptimeResult } from "@/lib/types";
import { isDemoMode } from "@/lib/demo/config";
import { fetchPublic } from "@/lib/demo/public-url";

/** The demo fetches visitor URLs: check every redirect hop is public. */
const checkedFetch: typeof fetch = (input, init) =>
  isDemoMode()
    ? fetchPublic(String(input), init ?? {})
    : fetch(input, init);

export async function runUptimeCheck(baseUrl: string): Promise<UptimeResult> {
  const start = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await checkedFetch(baseUrl, {
      method: "HEAD",
      redirect: "follow",
      signal: controller.signal,
      headers: { "User-Agent": "enigmic-monitor/1.0" },
    });

    const responseMs = Date.now() - start;
    const sslDaysLeft = await getSslDaysLeft(baseUrl);

    return {
      isUp: isUpStatus(baseUrl, response),
      statusCode: response.status,
      responseMs,
      sslDaysLeft,
      errorMessage: null,
    };
  } catch (err) {
    try {
      const response = await checkedFetch(baseUrl, {
        method: "GET",
        redirect: "follow",
        signal: AbortSignal.timeout(15_000),
        headers: { "User-Agent": "enigmic-monitor/1.0" },
      });
      const responseMs = Date.now() - start;
      const sslDaysLeft = await getSslDaysLeft(baseUrl);
      return {
        isUp: isUpStatus(baseUrl, response),
        statusCode: response.status,
        responseMs,
        sslDaysLeft,
        errorMessage: null,
      };
    } catch (getErr) {
      return {
        isUp: false,
        statusCode: null,
        responseMs: Date.now() - start,
        sslDaysLeft: await getSslDaysLeft(baseUrl),
        errorMessage:
          getErr instanceof Error ? getErr.message : String(getErr),
      };
    }
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * A site root is up below 500: client sites can answer 401/403 to bots (WAF,
 * Cloudflare challenge) while serving people fine. A URL with a path is an
 * endpoint check (`/health`, a BFF route) and must answer 2xx; otherwise a
 * Cloudflare Access 403 in front of an API would count as up.
 */
export function isUpStatus(baseUrl: string, response: Response): boolean {
  if (response.ok) return true;
  const isEndpoint = new URL(baseUrl).pathname !== "/";
  return !isEndpoint && response.status < 500;
}

async function getSslDaysLeft(baseUrl: string): Promise<number | null> {
  try {
    const hostname = new URL(baseUrl).hostname;
    return probeSslDays(hostname);
  } catch {
    return null;
  }
}

function probeSslDays(hostname: string): Promise<number | null> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      { host: hostname, port: 443, servername: hostname },
      () => {
        const cert = socket.getPeerCertificate();
        socket.end();
        if (!cert.valid_to) {
          resolve(null);
          return;
        }
        const expiry = new Date(cert.valid_to);
        const days = Math.floor(
          (expiry.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
        );
        resolve(days);
      },
    );
    socket.on("error", () => resolve(null));
    socket.setTimeout(5000, () => {
      socket.destroy();
      resolve(null);
    });
  });
}
