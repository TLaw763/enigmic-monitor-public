import type { AlertSeverity } from "@/lib/security/types";
import { SEVERITY_RANK } from "@/lib/security/types";

export interface NotifiableAlert {
  siteId: string;
  siteName: string;
  source: string;
  advisoryId: string;
  severity: AlertSeverity;
  title: string;
  componentName: string;
  installedVersion: string;
  fixedVersion: string | null;
  activelyExploited: boolean;
  url: string | null;
}

export function alertThreshold(): AlertSeverity {
  const value = process.env.ALERT_MIN_SEVERITY?.toLowerCase();
  return value === "critical" || value === "high" || value === "medium" || value === "low"
    ? value
    : "high";
}

/** Critical or known-exploited: sent on its own, at the loudest priority. */
export function isUrgent(alert: Pick<NotifiableAlert, "severity" | "activelyExploited">): boolean {
  return alert.severity === "critical" || alert.activelyExploited;
}

/** ntfy priorities: 5 urgent, 4 high, 3 default, 2 low (no sound). */
export type NoticePriority = 5 | 4 | 3 | 2;

const NTFY_TAGS: Record<NoticePriority, string> = {
  5: "rotating_light",
  4: "warning",
  3: "information_source",
  2: "white_check_mark",
};

export function notificationChannelsConfigured(): boolean {
  return Boolean(
    process.env.ALERT_WEBHOOK_URL ||
      (process.env.RESEND_API_KEY &&
        process.env.ALERT_EMAIL_TO &&
        process.env.ALERT_EMAIL_FROM),
  );
}

function appUrl(): string {
  return (process.env.AUTH_URL ?? "http://localhost:3005").replace(/\/$/, "");
}

export function formatDigest(alerts: NotifiableAlert[]): {
  subject: string;
  text: string;
} {
  const sorted = [...alerts].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
  );
  const sites = new Set(alerts.map((alert) => alert.siteId)).size;

  // Platform bulletins apply to every site on the platform: list each once.
  const bulletins = new Map<string, NotifiableAlert[]>();
  const perSite: NotifiableAlert[] = [];
  for (const alert of sorted) {
    if (alert.source === "vercel-bulletin") {
      const list = bulletins.get(alert.advisoryId) ?? [];
      list.push(alert);
      bulletins.set(alert.advisoryId, list);
    } else {
      perSite.push(alert);
    }
  }

  const parts: string[] = [];
  if (perSite.length > 0) {
    parts.push(`${perSite.length} new vulnerabilit${perSite.length === 1 ? "y" : "ies"}`);
  }
  if (bulletins.size > 0) {
    parts.push(`${bulletins.size} Vercel bulletin${bulletins.size === 1 ? "" : "s"}`);
  }
  const subject = `Enigmic Monitor: ${parts.join(" and ")} on ${sites} site${sites === 1 ? "" : "s"}`;

  const bySite = new Map<string, NotifiableAlert[]>();
  for (const alert of perSite) {
    const list = bySite.get(alert.siteId) ?? [];
    list.push(alert);
    bySite.set(alert.siteId, list);
  }

  const lines: string[] = [subject, ""];
  for (const [, affected] of bulletins) {
    const [first] = affected;
    lines.push(`${first.title}`);
    lines.push(`  Affects: ${affected.map((alert) => alert.siteName).join(", ")}`);
    if (first.url) lines.push(`  ${first.url}`);
    lines.push("");
  }
  for (const [siteId, siteAlerts] of bySite) {
    lines.push(`${siteAlerts[0].siteName} — ${appUrl()}/sites/${siteId}`);
    for (const alert of siteAlerts) {
      const fix = alert.fixedVersion
        ? `update ${alert.installedVersion} → ${alert.fixedVersion}`
        : alert.source === "node"
          ? `runs ${alert.installedVersion}`
          : `installed ${alert.installedVersion}, no fix listed`;
      const exploited = alert.activelyExploited ? " [EXPLOITED IN THE WILD]" : "";
      lines.push(
        `  • [${alert.severity.toUpperCase()}]${exploited} ${alert.title} (${fix})`,
      );
      if (alert.url) lines.push(`    ${alert.url}`);
    }
    lines.push("");
  }

  return { subject, text: lines.join("\n").trimEnd() };
}

export function webhookRequest(
  url: string,
  subject: string,
  text: string,
  priority: NoticePriority,
  token?: string,
): RequestInit {
  const host = new URL(url).host;
  const urgentText = priority === 5 ? `URGENT: ${text}` : text;

  if (host.endsWith("discord.com") || host.endsWith("discordapp.com")) {
    // Discord caps message content at 2000 characters.
    return {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: urgentText.length > 1990 ? `${urgentText.slice(0, 1987)}...` : urgentText,
      }),
    };
  }
  if (host === "hooks.slack.com") {
    return {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: urgentText }),
    };
  }
  // Plain text works for ntfy and most generic receivers; ntfy reads the
  // priority, tags and click-through link from headers, and a self-hosted
  // server with deny-all access needs the publisher's access token.
  const headers: Record<string, string> = {
    "Content-Type": "text/plain; charset=utf-8",
    Title: subject,
    Priority: String(priority),
    Tags: NTFY_TAGS[priority],
    Click: appUrl(),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return { method: "POST", headers, body: text };
}

async function postWebhook(
  url: string,
  subject: string,
  text: string,
  priority: NoticePriority,
) {
  const init = webhookRequest(url, subject, text, priority, process.env.ALERT_WEBHOOK_TOKEN);
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`Webhook returned HTTP ${response.status}`);
  }
}

async function sendResendEmail(subject: string, text: string) {
  const to = process.env
    .ALERT_EMAIL_TO!.split(",")
    .map((email) => email.trim())
    .filter(Boolean);

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.ALERT_EMAIL_FROM,
      to,
      subject,
      text,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`Resend returned HTTP ${response.status}`);
  }
}

/**
 * Send one digest through every configured channel: urgent digests (critical
 * or known-exploited) at priority 5, the rest at 4. Returns true when at least
 * one channel accepted it.
 */
export async function sendAlertDigest(
  alerts: NotifiableAlert[],
  urgent = alerts.some(isUrgent),
): Promise<boolean> {
  if (alerts.length === 0) return false;
  const { subject, text } = formatDigest(alerts);
  return sendNotice(urgent ? `URGENT: ${subject}` : subject, text, urgent ? 5 : 4);
}

/**
 * Send a message through every configured channel. Email only carries alert
 * digests (priority 4 and up); lower-priority notices such as the daily
 * heartbeat go to the webhook alone.
 */
export async function sendNotice(
  subject: string,
  text: string,
  priority: NoticePriority,
): Promise<boolean> {
  let delivered = false;

  if (process.env.ALERT_WEBHOOK_URL) {
    try {
      await postWebhook(process.env.ALERT_WEBHOOK_URL, subject, text, priority);
      delivered = true;
    } catch (err) {
      console.error("[security] Webhook notification failed:", err);
    }
  }

  if (priority < 4) return delivered;

  if (
    process.env.RESEND_API_KEY &&
    process.env.ALERT_EMAIL_TO &&
    process.env.ALERT_EMAIL_FROM
  ) {
    try {
      await sendResendEmail(subject, text);
      delivered = true;
    } catch (err) {
      console.error("[security] Email notification failed:", err);
    }
  }

  return delivered;
}
