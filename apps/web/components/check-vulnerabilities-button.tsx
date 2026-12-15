"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export function CheckVulnerabilitiesButton() {
  const [state, setState] = useState<"idle" | "loading" | "queued" | "error">(
    "idle",
  );

  async function handleClick() {
    setState("loading");
    const res = await fetch("/api/security/scan", { method: "POST" });
    setState(res.ok ? "queued" : "error");
  }

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={handleClick}
      disabled={state === "loading" || state === "queued"}
    >
      {state === "loading"
        ? "Queueing..."
        : state === "queued"
          ? "Scan queued (refresh in a minute)"
          : state === "error"
            ? "Failed, try again"
            : "Check now"}
    </Button>
  );
}
