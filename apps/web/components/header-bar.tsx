"use client";

import { AppHeader, type NavItem } from "@enigmic-co/ui/AppHeader";
import { Globe, Plus } from "lucide-react";
import { signOutAction } from "@/lib/sign-out-action";

/** The shared Enigmic header (styling guide, "App shell") with the monitor's links. */
export function HeaderBar({
  displayName,
  owner,
  demo = false,
}: {
  /** Public demo: no accounts, so no sign-in or account menu. */
  demo?: boolean;
  /** null when signed out. */
  displayName: string | null;
  owner: boolean;
}) {
  const nav: NavItem[] = demo
    ? [{ href: "/", label: "Demo sites", icon: Globe, exact: true }]
    : displayName
    ? [
        { href: "/", label: "Sites", icon: Globe, exact: true },
        ...(owner ? [{ href: "/sites/new", label: "Add site", icon: Plus }] : []),
      ]
    : [];

  return (
    <AppHeader
      brand={{ href: "/", name: demo ? "Enigmic Monitor demo" : "Enigmic Monitor" }}
      nav={nav}
      account={
        demo
          ? undefined
          : displayName
          ? {
              status: "signed-in",
              displayName,
              accountHref: "/account",
              links: owner ? [{ href: "/workspace", label: "Workspace" }] : [],
              onSignOut: () => {
                void signOutAction();
              },
            }
          : { status: "signed-out", signInHref: "/login" }
      }
      phoneMenu
    />
  );
}
