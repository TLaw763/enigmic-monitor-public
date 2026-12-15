"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

interface RunUptimeButtonProps {
  siteId: string;
}

export function RunUptimeButton({ siteId }: RunUptimeButtonProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/sites/${siteId}/uptime`, { method: "POST" });
      if (res.ok) {
        router.refresh();
      } else {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "Could not check uptime");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button variant="outline" onClick={handleClick} disabled={loading}>
        {loading ? "Checking..." : "Check uptime"}
      </Button>
      {error ? (
        <span role="alert" className="max-w-64 text-right text-xs text-danger">
          {error}
        </span>
      ) : null}
    </span>
  );
}
