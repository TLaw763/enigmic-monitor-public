"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PlatformSelect } from "@/components/platform-select";
import type { SitePlatform } from "@/components/platform-select";
import { PlatformIcon } from "@/components/platform-icon";
import { GroupSelect, type GroupOption } from "@/components/group-select";

interface SiteSettingsFormProps {
  site: {
    id: string;
    name: string;
    clientName: string;
    baseUrl: string;
    stagingUrl: string | null;
    maxPages: number;
    jsBudgetKb: number;
    browserMode: boolean;
    auditsEnabled: boolean;
    lighthousePages: number;
    platform: SitePlatform;
    sitemapUrl: string | null;
    auditExcludePaths: string | null;
    vercelProject: string | null;
    wordpressAuditKeyConfigured: boolean;
    groupId: string | null;
  };
  /** Only workspace owners can move a site between groups. */
  groups: GroupOption[] | null;
}

export function SiteSettingsForm({ site, groups }: SiteSettingsFormProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [testingPlugin, setTestingPlugin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pluginTestResult, setPluginTestResult] = useState<string | null>(null);
  const [platform, setPlatform] = useState<SitePlatform>(site.platform);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSaved(false);
    setPluginTestResult(null);

    const form = new FormData(e.currentTarget);
    const wordpressAuditKey = String(
      form.get("wordpressAuditKey") ?? "",
    ).trim();

    const body: Record<string, unknown> = {
      name: form.get("name"),
      clientName: form.get("clientName"),
      baseUrl: String(form.get("baseUrl") ?? "").replace(/\/$/, ""),
      stagingUrl: form.get("stagingUrl") || undefined,
      maxPages: Number(form.get("maxPages") || 50),
      jsBudgetKb: Number(form.get("jsBudgetKb") || 300),
      browserMode: form.get("browserMode") === "on",
      auditsEnabled: form.get("auditsEnabled") === "on",
      lighthousePages: Number(form.get("lighthousePages") || 5),
      platform: form.get("platform") || "generic",
      sitemapUrl: form.get("sitemapUrl") || undefined,
      auditExcludePaths: form.get("auditExcludePaths") || undefined,
    };

    if (form.has("groupId")) {
      body.groupId = form.get("groupId") || null;
    }

    if (form.has("vercelProject")) {
      body.vercelProject = String(form.get("vercelProject") ?? "").trim();
    }

    if (wordpressAuditKey) {
      body.wordpressAuditKey = wordpressAuditKey;
    }

    const res = await fetch(`/api/sites/${site.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const data = await res.json();
      setError(data.error ?? "Failed to update site");
      setLoading(false);
      return;
    }

    setSaved(true);
    setLoading(false);
    router.refresh();
  }

  async function testWordPressPlugin() {
    setTestingPlugin(true);
    setPluginTestResult(null);
    setError(null);

    const input = document.getElementById(
      "wordpressAuditKey",
    ) as HTMLInputElement | null;
    const apiKey = input?.value.trim() || undefined;

    const res = await fetch(`/api/sites/${site.id}/wordpress/test`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(apiKey ? { apiKey } : {}),
    });

    const data = await res.json();
    setTestingPlugin(false);

    if (!res.ok || !data.ok) {
      setPluginTestResult(data.error ?? "Plugin connection failed");
      return;
    }

    const version = data.health?.wordpressVersion
      ? `WordPress ${data.health.wordpressVersion}`
      : "WordPress plugin reachable";
    setPluginTestResult(`Connected — ${version}`);
  }

  const auditBaseUrl = site.baseUrl.replace(/\/$/, "");

  return (
    <Card>
      <CardHeader>
        <CardTitle>Audit settings</CardTitle>
        <CardDescription>
          Tune crawl depth, performance checks, and platform-specific audit
          sources. Changes apply to the next audit run.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="name">Site name</Label>
              <Input id="name" name="name" required defaultValue={site.name} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="clientName">Client name</Label>
              <Input
                id="clientName"
                name="clientName"
                required
                defaultValue={site.clientName}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="baseUrl">Production URL</Label>
            <Input
              id="baseUrl"
              name="baseUrl"
              type="url"
              required
              defaultValue={site.baseUrl}
            />
            <p className="text-xs text-muted-foreground">
              Prefer HTTPS. HTTP URLs are upgraded automatically during audits.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="stagingUrl">Staging URL (optional)</Label>
            <Input
              id="stagingUrl"
              name="stagingUrl"
              type="url"
              defaultValue={site.stagingUrl ?? ""}
            />
          </div>
          {groups ? (
            <div className="space-y-2">
              <Label htmlFor="groupId">Group</Label>
              <GroupSelect groups={groups} defaultValue={site.groupId} />
            </div>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="platform" className="flex items-center gap-2">
              Platform
              <PlatformIcon platform={platform} decorative />
            </Label>
            <PlatformSelect
              defaultValue={site.platform}
              onChange={(event) =>
                setPlatform(event.target.value as SitePlatform)
              }
            />
            <p className="text-xs text-muted-foreground">
              WordPress and Webflow audits include platform-specific security
              and hygiene checks. WordPress and Vercel sites also get daily
              vulnerability alerts.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="sitemapUrl">Sitemap URL</Label>
            <Input
              id="sitemapUrl"
              name="sitemapUrl"
              type="url"
              defaultValue={site.sitemapUrl ?? ""}
              placeholder={
                platform === "wordpress"
                  ? "https://example.com/sitemap_index.xml"
                  : "https://example.com/sitemap.xml"
              }
            />
            <p className="text-xs text-muted-foreground">
              Audits crawl this sitemap to discover pages. Leave blank to use
              /sitemap.xml automatically.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="auditExcludePaths">Exclude paths from audit</Label>
            <Input
              id="auditExcludePaths"
              name="auditExcludePaths"
              defaultValue={site.auditExcludePaths ?? ""}
              placeholder="/blog, /news"
            />
            <p className="text-xs text-muted-foreground">
              Comma-separated URL path prefixes to skip when discovering pages
              (e.g. /blog ignores blog posts and Yoast post sitemaps).
            </p>
          </div>

          {platform === "vercel" && (
            <div className="space-y-3 rounded-md border bg-muted/20 p-4">
              <div>
                <h3 className="text-sm font-semibold">Vercel project</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  The project name in Vercel. The daily vulnerability scan reads
                  its Node.js version and linked GitHub repo from the Vercel
                  API, then checks the app&apos;s lockfile against OSV
                  advisories.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="vercelProject">Project name</Label>
                <Input
                  id="vercelProject"
                  name="vercelProject"
                  defaultValue={site.vercelProject ?? ""}
                  placeholder="card-web"
                />
              </div>
            </div>
          )}

          {platform === "wordpress" && (
            <div className="space-y-3 rounded-md border bg-muted/20 p-4">
              <div>
                <h3 className="text-sm font-semibold">Enigmic Audit Helper</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Paste the API key from the WordPress plugin settings. Audits
                  will call{" "}
                  <code className="rounded bg-background px-1">
                    /wp-json/enigmic/v1/audit
                  </code>{" "}
                  for internal WordPress checks, then merge those results with
                  the external crawl and Lighthouse.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="wordpressAuditKey">Plugin API key</Label>
                <Input
                  id="wordpressAuditKey"
                  name="wordpressAuditKey"
                  type="password"
                  autoComplete="off"
                  placeholder={
                    site.wordpressAuditKeyConfigured
                      ? "Key saved — paste a new key to replace"
                      : "Paste API key from WordPress plugin"
                  }
                />
              </div>
              <div className="space-y-1 text-xs text-muted-foreground">
                <p>Health: {auditBaseUrl}/wp-json/enigmic/v1/health</p>
                <p>Audit: {auditBaseUrl}/wp-json/enigmic/v1/audit</p>
                <p>Header: X-Enigmic-Audit-Key</p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={testWordPressPlugin}
                disabled={testingPlugin}
              >
                {testingPlugin
                  ? "Testing connection..."
                  : "Test plugin connection"}
              </Button>
              {pluginTestResult && (
                <p
                  className={`text-sm ${
                    pluginTestResult.startsWith("Connected")
                      ? "text-success"
                      : "text-danger"
                  }`}
                >
                  {pluginTestResult}
                </p>
              )}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="maxPages">Max pages</Label>
              <Input
                id="maxPages"
                name="maxPages"
                type="number"
                defaultValue={site.maxPages}
                min={1}
                max={500}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="jsBudgetKb">JS budget (KB)</Label>
              <Input
                id="jsBudgetKb"
                name="jsBudgetKb"
                type="number"
                defaultValue={site.jsBudgetKb}
                min={50}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lighthousePages">Lighthouse pages</Label>
              <Input
                id="lighthousePages"
                name="lighthousePages"
                type="number"
                defaultValue={site.lighthousePages}
                min={1}
                max={20}
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="browserMode"
              name="browserMode"
              defaultChecked={site.browserMode}
            />
            <Label htmlFor="browserMode">
              Enable browser checks (console errors, requires Playwright)
            </Label>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="auditsEnabled"
              name="auditsEnabled"
              defaultChecked={site.auditsEnabled}
            />
            <Label htmlFor="auditsEnabled">
              Daily audits (turn off for APIs with no web pages; uptime and
              vulnerability checks continue)
            </Label>
          </div>
          {error && <p className="text-sm text-danger">{error}</p>}
          {saved && <p className="text-sm text-success">Settings saved.</p>}
          <Button type="submit" disabled={loading}>
            {loading ? "Saving..." : "Save settings"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
