"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface ReviewAlertButtonProps {
  alertId: string;
  /** True when the alert is already marked reviewed (the button restores it). */
  reviewed: boolean;
  /** Platform bulletins are reviewed for every site in the workspace. */
  workspaceWide: boolean;
}

export function ReviewAlertButton({
  alertId,
  reviewed,
  workspaceWide,
}: ReviewAlertButtonProps) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function save(dismissed: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch(`/api/security/alerts/${alertId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dismissed, note }),
      });
      if (!res.ok) {
        setFailed(true);
        return;
      }
      setAsking(false);
      setNote("");
      router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const error = failed && (
    <span role="alert" className="text-xs text-destructive">
      Couldn&apos;t save, try again
    </span>
  );

  if (reviewed) {
    return (
      <span className="flex items-center gap-2">
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => save(false)}>
          {busy ? "Restoring..." : "Restore"}
        </Button>
        {error}
      </span>
    );
  }

  if (!asking) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setAsking(true)}>
        Mark reviewed
      </Button>
    );
  }

  return (
    <form
      className="flex w-full flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void save(true);
      }}
    >
      <Input
        autoFocus
        value={note}
        onChange={(event) => setNote(event.target.value)}
        maxLength={500}
        aria-label="Why this doesn't apply (optional)"
        placeholder="Why this doesn't apply (optional)"
        className="h-8 min-w-48 flex-1 text-sm"
      />
      <Button type="submit" size="sm" disabled={busy}>
        {busy
          ? "Saving..."
          : workspaceWide
            ? "Not applicable, all sites"
            : "Not applicable"}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={busy}
        onClick={() => setAsking(false)}
      >
        Cancel
      </Button>
      {error}
    </form>
  );
}
