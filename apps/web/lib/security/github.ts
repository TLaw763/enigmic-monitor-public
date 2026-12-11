const GITHUB_API = "https://api.github.com";

/**
 * Raw contents of a repo file, or null when it doesn't exist. Private repos
 * need GITHUB_TOKEN (fine-grained, Contents: read-only).
 */
export async function fetchRepoFile(
  owner: string,
  repo: string,
  path: string,
  ref: string | null,
): Promise<string | null> {
  const url = new URL(
    `${GITHUB_API}/repos/${owner}/${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}`,
  );
  if (ref) url.searchParams.set("ref", ref);

  const headers: Record<string, string> = {
    Accept: "application/vnd.github.raw+json",
    "User-Agent": "enigmic-monitor/1.0",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`GitHub ${owner}/${repo}/${path} returned HTTP ${response.status}`);
  }
  return response.text();
}
