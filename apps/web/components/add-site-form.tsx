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

interface AddSiteFormProps {
  groups: GroupOption[];
  defaultGroupId?: string | null;
}

export function AddSiteForm({ groups, defaultGroupId }: AddSiteFormProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [platform, setPlatform] = useState<SitePlatform>("generic");

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const form = new FormData(e.currentTarget);
    const body = {
      name: form.get("name"),
      clientName: form.get("clientName"),
      baseUrl: form.get("baseUrl"),
      stagingUrl: form.get("stagingUrl") || undefined,
      maxPages: Number(form.get("maxPages") || 50),
      jsBudgetKb: Number(form.get("jsBudgetKb") || 300),
      browserMode: form.get("browserMode") === "on",
      lighthousePages: Number(form.get("lighthousePages") || 5),
      platform: form.get("platform") || "generic",
      sitemapUrl: form.get("sitemapUrl") || undefined,
      groupId: form.get("groupId") || null,
    };

    const res = await fetch("/api/sites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const data = await res.json();
      setError(data.error ?? "Failed to create site");
      setLoading(false);
      return;
    }

    const site = await res.json();
    router.push(`/sites/${site.id}`);
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Add client site</CardTitle>
        <CardDescription>
          Configure a site for monitoring and scheduled audits.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="name">Site name</Label>
              <Input id="name" name="name" required placeholder="Acme Corp" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="clientName">Client name</Label>
              <Input
                id="clientName"
                name="clientName"
                required
                placeholder="Acme Corporation"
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
              placeholder="https://example.com"
            />
            <p className="text-xs text-muted-foreground">
              Use HTTPS when possible. HTTP URLs are upgraded automatically
              during audits.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="stagingUrl">Staging URL (optional)</Label>
            <Input
              id="stagingUrl"
              name="stagingUrl"
              type="url"
              placeholder="https://staging.example.com"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="groupId">Group</Label>
            <GroupSelect groups={groups} defaultValue={defaultGroupId} />
            <p className="text-xs text-muted-foreground">
              Groups organise the Sites screen, e.g. your own apps apart from
              client sites.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="platform" className="flex items-center gap-2">
              Platform
              <PlatformIcon platform={platform} decorative />
            </Label>
            <PlatformSelect
              onChange={(event) =>
                setPlatform(event.target.value as SitePlatform)
              }
            />
            <p className="text-xs text-muted-foreground">
              Tailors the audit with WordPress- or Webflow-specific checks.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="sitemapUrl">Sitemap URL (optional)</Label>
            <Input
              id="sitemapUrl"
              name="sitemapUrl"
              type="url"
              placeholder="https://example.com/sitemap.xml"
            />
            <p className="text-xs text-muted-foreground">
              Used to discover pages during audits. Defaults to /sitemap.xml if
              left blank. WordPress often uses /sitemap_index.xml.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="maxPages">Max pages</Label>
              <Input
                id="maxPages"
                name="maxPages"
                type="number"
                defaultValue={50}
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
                defaultValue={300}
                min={50}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lighthousePages">Lighthouse pages</Label>
              <Input
                id="lighthousePages"
                name="lighthousePages"
                type="number"
                defaultValue={5}
                min={1}
                max={20}
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input type="checkbox" id="browserMode" name="browserMode" />
            <Label htmlFor="browserMode">
              Enable browser checks (console errors, requires Playwright)
            </Label>
          </div>
          {error && <p className="text-sm text-danger">{error}</p>}
          <Button type="submit" disabled={loading}>
            {loading ? "Creating..." : "Add site"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
