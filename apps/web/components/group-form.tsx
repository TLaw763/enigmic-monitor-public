"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface GroupFormProps {
  /** Omit to create a new group. */
  group?: { id: string; name: string; description: string | null };
  triggerLabel: string;
  triggerVariant?: "default" | "outline";
}

/** Button that opens a dialog to create or rename a group. */
export function GroupForm({
  group,
  triggerLabel,
  triggerVariant = "default",
}: GroupFormProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const form = new FormData(e.currentTarget);
    const res = await fetch(group ? `/api/groups/${group.id}` : "/api/groups", {
      method: group ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.get("name"),
        description: form.get("description") ?? "",
      }),
    });

    setLoading(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Failed to save group");
      return;
    }

    setOpen(false);
    if (group) {
      router.refresh();
    } else {
      const created = await res.json();
      router.push(`/groups/${created.id}`);
    }
  }

  function close() {
    setOpen(false);
    setError(null);
  }

  return (
    <>
      <Button variant={triggerVariant} onClick={() => setOpen(true)}>
        {triggerLabel}
      </Button>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-overlay p-4 pt-[15vh]"
          onClick={(e) => {
            if (e.target === e.currentTarget) close();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
          }}
        >
          <Card
            role="dialog"
            aria-modal="true"
            aria-labelledby="group-form-title"
            className="w-full max-w-lg"
          >
            <CardHeader>
              <CardTitle id="group-form-title">
                {group ? "Edit group" : "New group"}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="group-name">Group name</Label>
                    <Input
                      id="group-name"
                      name="name"
                      required
                      maxLength={80}
                      defaultValue={group?.name}
                      placeholder="Enigmic apps"
                      autoFocus
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="group-description">
                      Description (optional)
                    </Label>
                    <Input
                      id="group-description"
                      name="description"
                      maxLength={300}
                      defaultValue={group?.description ?? ""}
                      placeholder="Card platform and competition tools"
                    />
                  </div>
                </div>
                {error && <p className="text-sm text-danger">{error}</p>}
                <div className="flex gap-2">
                  <Button type="submit" disabled={loading}>
                    {loading ? "Saving..." : group ? "Save" : "Create group"}
                  </Button>
                  <Button type="button" variant="outline" onClick={close}>
                    Cancel
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}

export function DeleteGroupButton({
  groupId,
  groupName,
}: {
  groupId: string;
  groupName: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleDelete() {
    if (
      !window.confirm(
        `Delete the group "${groupName}"? Its sites are kept and move to Ungrouped.`,
      )
    ) {
      return;
    }
    setLoading(true);
    const res = await fetch(`/api/groups/${groupId}`, { method: "DELETE" });
    setLoading(false);
    if (res.ok) {
      router.push("/");
      router.refresh();
    } else {
      window.alert("Failed to delete the group.");
    }
  }

  return (
    <Button variant="outline" onClick={handleDelete} disabled={loading}>
      {loading ? "Deleting..." : "Delete group"}
    </Button>
  );
}
