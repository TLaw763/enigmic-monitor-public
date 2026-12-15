"use client";

import { useState } from "react";
import Link from "next/link";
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

export interface DemoVisitorPanelProps {
  visitor: {
    siteId: string;
    name: string;
    baseUrl: string;
    expiresAt: string;
  } | null;
  limits: { maxPages: number; auditsPerSite: number; ttlHours: number };
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Add one site of your own to the demo, or see and remove the one you added. */
export function DemoVisitorPanel({ visitor, limits }: DemoVisitorPanelProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAdd(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const url = String(new FormData(e.currentTarget).get("url") ?? "");
    try {
      const res = await fetch("/api/demo/site", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "Could not add the site");
        return;
      }
      router.push(`/sites/${data.siteId}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleRemove() {
    setLoading(true);
    setError(null);
    try {
      await fetch("/api/demo/site", { method: "DELETE" });
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Try it on your own site</CardTitle>
        <CardDescription>
          Add one site and the monitor runs an uptime check and an audit of up
          to {limits.maxPages} pages, with Lighthouse on the home page. You get{" "}
          {limits.auditsPerSite} audits. Your site and its results are deleted
          after {limits.ttlHours} hours, and you lose access to them as soon
          as you close your browser.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {visitor ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <Link
                href={`/sites/${visitor.siteId}`}
                className="font-medium hover:underline"
              >
                {visitor.name}
              </Link>
              <p className="text-sm text-muted-foreground">
                {visitor.baseUrl} · deleted at {formatTime(visitor.expiresAt)}
              </p>
            </div>
            <div className="flex gap-2">
              <Button asChild>
                <Link href={`/sites/${visitor.siteId}`}>Open report</Link>
              </Button>
              <Button variant="outline" onClick={handleRemove} disabled={loading}>
                {loading ? "Removing..." : "Remove"}
              </Button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleAdd}
            className="flex flex-col gap-2 sm:flex-row sm:items-end"
          >
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="demo-url">Site URL</Label>
              <Input
                id="demo-url"
                name="url"
                type="text"
                inputMode="url"
                placeholder="https://example.com"
                autoComplete="url"
                required
              />
            </div>
            <Button type="submit" disabled={loading}>
              {loading ? "Adding..." : "Add and audit"}
            </Button>
          </form>
        )}
        {error ? (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
