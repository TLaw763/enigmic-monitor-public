import * as React from "react";
import { cn } from "@/lib/utils";

export const SITE_PLATFORMS = [
  { value: "wordpress", label: "WordPress" },
  { value: "webflow", label: "Webflow" },
  { value: "vercel", label: "Vercel / Next.js app" },
  { value: "generic", label: "Other / custom" },
] as const;

export type SitePlatform = (typeof SITE_PLATFORMS)[number]["value"];

interface PlatformSelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  id?: string;
  name?: string;
  defaultValue?: SitePlatform;
}

export function PlatformSelect({
  className,
  id = "platform",
  name = "platform",
  defaultValue = "generic",
  ...props
}: PlatformSelectProps) {
  return (
    <select
      id={id}
      name={name}
      defaultValue={defaultValue}
      className={cn(
        "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      {SITE_PLATFORMS.map((platform) => (
        <option key={platform.value} value={platform.value}>
          {platform.label}
        </option>
      ))}
    </select>
  );
}

export function platformLabel(platform: string | null | undefined): string {
  return (
    SITE_PLATFORMS.find((item) => item.value === platform)?.label ??
    "Other / custom"
  );
}
