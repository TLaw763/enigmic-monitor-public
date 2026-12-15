"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

interface RunAuditButtonProps {
  siteId: string;
  size?: "default" | "sm" | "lg" | "icon";
  variant?: "default" | "outline" | "secondary" | "ghost" | "link";
  label?: string;
  loadingLabel?: string;
}

export function RunAuditButton({
  siteId,
  size = "default",
  variant = "default",
  label = "Run audit now",
  loadingLabel = "Queueing audit...",
}: RunAuditButtonProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/sites/${siteId}/audit`, { method: "POST" });
      if (res.ok) {
        router.refresh();
      } else {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "Could not start the audit");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        onClick={handleClick}
        disabled={loading}
        size={size}
        variant={variant}
      >
        {loading ? loadingLabel : label}
      </Button>
      {error ? (
        <span role="alert" className="max-w-64 text-right text-xs text-danger">
          {error}
        </span>
      ) : null}
    </span>
  );
}
