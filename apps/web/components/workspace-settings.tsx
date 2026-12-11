"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type SiteOption = { id: string; name: string; clientName: string };
type Member = {
  userId: string;
  role: string;
  email: string;
  name: string | null;
  siteIds: string[];
};
type Invite = { id: string; email: string; expiresAt: string };

type WorkspacePayload = {
  team: { id: string; name: string };
  currentUser: { id: string; isOwner: boolean; role: string };
  members: Member[];
  invites: Invite[];
  sites: SiteOption[];
};

export function WorkspaceSettings() {
  const [data, setData] = useState<WorkspacePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [lastInviteUrl, setLastInviteUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/workspace");
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(body.error ?? "Failed to load workspace");
      setData(null);
      return;
    }
    setError(null);
    setData(await res.json());
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Workspace</CardTitle>
          <CardDescription>{error}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (!data) {
    return <p className="text-muted-foreground text-sm">Loading workspace…</p>;
  }

  if (!data.currentUser.isOwner) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{data.team.name}</CardTitle>
          <CardDescription>
            You are a workspace member. Site access is managed by your team
            lead.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm">
            Sites you can access:{" "}
            {data.sites.filter((s) =>
              data.members
                .find((m) => m.userId === data.currentUser.id)
                ?.siteIds.includes(s.id),
            ).length || 0}
          </p>
        </CardContent>
      </Card>
    );
  }

  async function sendInvite(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setLastInviteUrl(null);
    try {
      const res = await fetch("/api/workspace/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: inviteEmail }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? "Invite failed");
        return;
      }
      setInviteEmail("");
      setLastInviteUrl(body.invite?.inviteUrl ?? null);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function revokeInvite(id: string) {
    await fetch(`/api/workspace/invites/${id}`, { method: "DELETE" });
    await load();
  }

  async function saveSites(memberUserId: string, siteIds: string[]) {
    setBusy(true);
    try {
      const res = await fetch(`/api/workspace/members/${memberUserId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ siteIds }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.error ?? "Failed to update site access");
        return;
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function removeMember(memberUserId: string) {
    if (!confirm("Remove this member from the workspace?")) return;
    await fetch(`/api/workspace/members/${memberUserId}`, { method: "DELETE" });
    await load();
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{data.team.name}</CardTitle>
          <CardDescription>
            Invite people to the workspace, then choose which sites each member
            can monitor.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={sendInvite}
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
          >
            <div className="flex-1 space-y-2">
              <Label htmlFor="invite-email">Invite by email</Label>
              <Input
                id="invite-email"
                type="email"
                required
                placeholder="colleague@enigmic.co.za"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={busy}>
              Send invite
            </Button>
          </form>
          {lastInviteUrl ? (
            <p className="text-muted-foreground mt-3 text-sm">
              Share this link:{" "}
              <code className="text-foreground break-all">{lastInviteUrl}</code>
            </p>
          ) : null}
          {data.invites.length > 0 ? (
            <ul className="mt-4 space-y-2 text-sm">
              {data.invites.map((inv) => (
                <li
                  key={inv.id}
                  className="flex items-center justify-between gap-2 border-b py-2"
                >
                  <span>
                    Pending: {inv.email} (expires{" "}
                    {new Date(inv.expiresAt).toLocaleDateString()})
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => revokeInvite(inv.id)}
                  >
                    Revoke
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Members & site access</CardTitle>
          <CardDescription>
            Owners see all sites. Members only see checked sites.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-8">
          {data.members.map((member) => (
            <div
              key={member.userId}
              className="space-y-3 border-b pb-6 last:border-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium">{member.name ?? member.email}</p>
                  <p className="text-muted-foreground text-sm">
                    {member.email} · {member.role}
                  </p>
                </div>
                {member.role === "member" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => removeMember(member.userId)}
                  >
                    Remove
                  </Button>
                ) : null}
              </div>
              {member.role === "owner" ? (
                <p className="text-muted-foreground text-sm">
                  Access to all sites
                </p>
              ) : (
                <MemberSitePicker
                  sites={data.sites}
                  selected={member.siteIds}
                  disabled={busy}
                  onSave={(siteIds) => saveSites(member.userId, siteIds)}
                />
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function MemberSitePicker({
  sites,
  selected,
  disabled,
  onSave,
}: {
  sites: SiteOption[];
  selected: string[];
  disabled: boolean;
  onSave: (siteIds: string[]) => void;
}) {
  const [draft, setDraft] = useState<string[]>(selected);

  useEffect(() => {
    setDraft(selected);
  }, [selected]);

  function toggle(id: string) {
    setDraft((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  if (sites.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No sites in this workspace yet.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {sites.map((site) => (
          <li key={site.id} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              id={`site-${site.id}`}
              checked={draft.includes(site.id)}
              onChange={() => toggle(site.id)}
              className="mt-1"
            />
            <label htmlFor={`site-${site.id}`}>
              {site.name}{" "}
              <span className="text-muted-foreground">({site.clientName})</span>
            </label>
          </li>
        ))}
      </ul>
      <Button
        type="button"
        size="sm"
        disabled={disabled}
        onClick={() => onSave(draft)}
      >
        Save site access
      </Button>
    </div>
  );
}
