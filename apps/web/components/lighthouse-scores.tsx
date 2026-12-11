interface LighthouseScoresProps {
  results: Array<{
    url: string;
    perfScore: number | null;
    a11yScore: number | null;
    seoScore: number | null;
    bestPracticesScore: number | null;
    lcpMs: number | null;
    cls: number | null;
  }>;
}

function scoreClass(score: number | null): string {
  if (score == null) return "text-muted-foreground";
  if (score >= 90) return "text-success";
  if (score >= 50) return "text-warning";
  return "text-danger";
}

export function LighthouseScores({ results }: LighthouseScoresProps) {
  if (results.length === 0) return null;

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">Lighthouse scores</h3>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Page</th>
              <th className="px-3 py-2 font-medium">Perf</th>
              <th className="px-3 py-2 font-medium">A11y</th>
              <th className="px-3 py-2 font-medium">SEO</th>
              <th className="px-3 py-2 font-medium">Best practices</th>
              <th className="px-3 py-2 font-medium">LCP</th>
              <th className="px-3 py-2 font-medium">CLS</th>
            </tr>
          </thead>
          <tbody>
            {results.map((result) => (
              <tr key={result.url} className="border-t">
                <td
                  className="max-w-[220px] truncate px-3 py-2"
                  title={result.url}
                >
                  {result.url.replace(/^https?:\/\//, "")}
                </td>
                <td
                  className={`px-3 py-2 font-medium tabular-nums ${scoreClass(result.perfScore)}`}
                >
                  {result.perfScore ?? "—"}
                </td>
                <td
                  className={`px-3 py-2 font-medium tabular-nums ${scoreClass(result.a11yScore)}`}
                >
                  {result.a11yScore ?? "—"}
                </td>
                <td
                  className={`px-3 py-2 font-medium tabular-nums ${scoreClass(result.seoScore)}`}
                >
                  {result.seoScore ?? "—"}
                </td>
                <td
                  className={`px-3 py-2 font-medium tabular-nums ${scoreClass(result.bestPracticesScore)}`}
                >
                  {result.bestPracticesScore ?? "—"}
                </td>
                <td className="px-3 py-2 tabular-nums text-muted-foreground">
                  {result.lcpMs != null ? `${Math.round(result.lcpMs)}ms` : "—"}
                </td>
                <td className="px-3 py-2 tabular-nums text-muted-foreground">
                  {result.cls != null ? result.cls.toFixed(3) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
