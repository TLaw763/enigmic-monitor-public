import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PlatformIcon } from "@/components/platform-icon";
import { SITE_PLATFORMS, platformLabel } from "@/components/platform-select";
import { formatUrl } from "@/lib/utils";

/** How many sites a group card lists before "+N more". */
const PREVIEW_COUNT = 3;

export interface GroupCardSite {
  id: string;
  name: string;
  baseUrl: string;
  platform: string;
  isDown: boolean;
}

export function GroupCard({
  href,
  name,
  description,
  sites,
  alertCount,
}: {
  href: string;
  name: string;
  description?: string | null;
  sites: GroupCardSite[];
  alertCount: number;
}) {
  const preview = sites.slice(0, PREVIEW_COUNT);
  const more = sites.length - preview.length;
  const downCount = sites.filter((site) => site.isDown).length;
  const platforms = SITE_PLATFORMS.map((p) => p.value).filter((value) =>
    sites.some((site) => site.platform === value),
  );

  return (
    <Link href={href} className="group block h-full">
      <Card className="flex h-full flex-col gap-3 transition-colors group-hover:bg-accent">
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle className="truncate text-xl group-hover:underline">
                {name}
              </CardTitle>
              <CardDescription>
                {sites.length} {sites.length === 1 ? "site" : "sites"}
                {description ? ` · ${description}` : ""}
              </CardDescription>
            </div>
            {platforms.length > 0 && (
              <div
                className="flex shrink-0 items-center gap-1.5"
                aria-label={`Platforms: ${platforms.map(platformLabel).join(", ")}`}
              >
                {platforms.map((platform) => (
                  <PlatformIcon
                    key={platform}
                    platform={platform}
                    className="h-5 w-5"
                  />
                ))}
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col gap-3">
          {preview.length === 0 ? (
            <p className="text-sm text-muted-foreground">No sites yet.</p>
          ) : (
            <ul className="space-y-2">
              {preview.map((site) => (
                <li key={site.id} className="flex items-center gap-2 text-sm">
                  <PlatformIcon platform={site.platform} />
                  <span className="truncate font-medium">{site.name}</span>
                  <span className="truncate text-muted-foreground">
                    {formatUrl(site.baseUrl)}
                  </span>
                  {site.isDown && (
                    <Badge variant="blocker" className="ml-auto shrink-0">
                      Down
                    </Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
          {more > 0 && (
            <p className="text-sm text-muted-foreground">+{more} more</p>
          )}
          {(downCount > 0 || alertCount > 0) && (
            <div className="mt-auto flex flex-wrap gap-2 pt-1">
              {downCount > 0 && (
                <Badge variant="blocker">{downCount} down</Badge>
              )}
              {alertCount > 0 && (
                <Badge variant="high">
                  {alertCount}{" "}
                  {alertCount === 1 ? "vulnerability" : "vulnerabilities"}
                </Badge>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </Link>
  );
}
