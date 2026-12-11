import { buildRecommendations } from "@/lib/audit-insights";

interface AuditRecommendationsProps {
  meta: Record<string, unknown> | null | undefined;
  pagesChecked: number | null;
  pageResultsCount: number;
  browserMode: boolean;
  findingsCount: number;
  platform?: string;
  sitemapUrl?: string | null;
  wordpressPluginConfigured?: boolean;
}

export function AuditRecommendations(props: AuditRecommendationsProps) {
  const tips = buildRecommendations({
    ...props,
    sitemapUrl: props.sitemapUrl,
  });

  if (
    props.platform === "wordpress" &&
    !props.wordpressPluginConfigured &&
    !tips.some((tip) => tip.includes("Enigmic Audit Helper"))
  ) {
    tips.unshift(
      "Add the Enigmic Audit Helper API key in site settings to run internal WordPress audits via the plugin API.",
    );
  }
  if (tips.length === 0) return null;

  return (
    <div className="rounded-md border px-4 py-3">
      <p className="text-sm font-semibold">Recommendations</p>
      <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
        {tips.map((tip) => (
          <li key={tip} className="flex gap-2">
            <span className="text-primary">•</span>
            <span>{tip}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
