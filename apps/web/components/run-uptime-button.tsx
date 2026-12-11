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

  async function handleClick() {
    setLoading(true);
    const res = await fetch(`/api/sites/${siteId}/uptime`, { method: "POST" });
    if (res.ok) {
      router.refresh();
    }
    setLoading(false);
  }

  return (
    <Button variant="outline" onClick={handleClick} disabled={loading}>
      {loading ? "Checking..." : "Check uptime"}
    </Button>
  );
}
