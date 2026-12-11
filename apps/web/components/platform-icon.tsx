import { Globe } from "lucide-react";
import { cn } from "@/lib/utils";
import { platformLabel } from "@/components/platform-select";

// Brand marks from Simple Icons 15.22.0 (CC0). Vercel uses currentColor so it
// stays visible in dark mode.
const BRAND_ICONS: Record<string, { path: string; className: string }> = {
  wordpress: {
    path: "M21.469 6.825c.84 1.537 1.318 3.3 1.318 5.175 0 3.979-2.156 7.456-5.363 9.325l3.295-9.527c.615-1.54.82-2.771.82-3.864 0-.405-.026-.78-.07-1.11m-7.981.105c.647-.03 1.232-.105 1.232-.105.582-.075.514-.93-.067-.899 0 0-1.755.135-2.88.135-1.064 0-2.85-.15-2.85-.15-.585-.03-.661.855-.075.885 0 0 .54.061 1.125.09l1.68 4.605-2.37 7.08L5.354 6.9c.649-.03 1.234-.1 1.234-.1.585-.075.516-.93-.065-.896 0 0-1.746.138-2.874.138-.2 0-.438-.008-.69-.015C4.911 3.15 8.235 1.215 12 1.215c2.809 0 5.365 1.072 7.286 2.833-.046-.003-.091-.009-.141-.009-1.06 0-1.812.923-1.812 1.914 0 .89.513 1.643 1.06 2.531.411.72.89 1.643.89 2.977 0 .915-.354 1.994-.821 3.479l-1.075 3.585-3.9-11.61.001.014zM12 22.784c-1.059 0-2.081-.153-3.048-.437l3.237-9.406 3.315 9.087c.024.053.05.101.078.149-1.12.393-2.325.609-3.582.609M1.211 12c0-1.564.336-3.05.935-4.39L7.29 21.709C3.694 19.96 1.212 16.271 1.211 12M12 0C5.385 0 0 5.385 0 12s5.385 12 12 12 12-5.385 12-12S18.615 0 12 0",
    className: "text-[#21759B] dark:text-[#5aa9d6]",
  },
  webflow: {
    path: "m24 4.515-7.658 14.97H9.149l3.205-6.204h-.144C9.566 16.713 5.621 18.973 0 19.485v-6.118s3.596-.213 5.71-2.435H0V4.515h6.417v5.278l.144-.001 2.622-5.277h4.854v5.244h.144l2.72-5.244H24Z",
    className: "text-[#146EF5] dark:text-[#4d8ff7]",
  },
  vercel: {
    path: "m12 1.608 12 20.784H0Z",
    className: "text-foreground",
  },
};

interface PlatformIconProps {
  platform: string | null | undefined;
  className?: string;
  /** Hide from screen readers when a visible label sits next to the icon. */
  decorative?: boolean;
}

export function PlatformIcon({
  platform,
  className,
  decorative = false,
}: PlatformIconProps) {
  const label = platformLabel(platform);
  const a11y = decorative
    ? { "aria-hidden": true as const }
    : { role: "img", "aria-label": label };
  const brand = platform ? BRAND_ICONS[platform] : undefined;

  if (!brand) {
    return (
      <Globe
        className={cn("h-4 w-4 shrink-0 text-muted-foreground", className)}
        {...a11y}
      >
        {decorative ? null : <title>{label}</title>}
      </Globe>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={cn("h-4 w-4 shrink-0", brand.className, className)}
      {...a11y}
    >
      {decorative ? null : <title>{label}</title>}
      <path d={brand.path} />
    </svg>
  );
}
