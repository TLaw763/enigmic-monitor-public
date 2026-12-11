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

  async function handleClick() {
    setLoading(true);
    try {
      const res = await fetch(`/api/sites/${siteId}/audit`, { method: "POST" });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button
      onClick={handleClick}
      disabled={loading}
      size={size}
      variant={variant}
    >
      {loading ? loadingLabel : label}
    </Button>
  );
}
