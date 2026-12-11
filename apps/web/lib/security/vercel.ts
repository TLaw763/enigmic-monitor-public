import type { AlertCandidate, InstalledComponent } from "@/lib/security/types";

const VERCEL_API = "https://api.vercel.com";
const BULLETIN_FEED_URL = "https://vercel.com/kb/kb-feed";

/** Bulletins older than this are not raised (the feed goes back years). */
export const BULLETIN_WINDOW_DAYS = 30;

// Monitored Vercel apps are Node apps (their inventory is an npm/pnpm
// lockfile), so a bulletin naming only another runtime doesn't apply to them.
const OTHER_RUNTIME = /\b(php|python|ruby|golang|java|bun|deno)\b/i;
const NODE_RUNTIME = /\b(node(\.js)?|next(\.js)?|npm|react|javascript)\b/i;
const CRITICAL_BULLETIN = /\b(remote code execution|rce|critical)\b/i;

export function bulletinAppliesToNode(title: string): boolean {
  return !OTHER_RUNTIME.test(title) || NODE_RUNTIME.test(title);
}

export interface VercelProjectInfo {
  name: string;
  nodeVersion: string | null;
  repo: { owner: string; name: string; branch: string | null } | null;
  rootDirectory: string | null;
}

export async function fetchVercelProject(
  project: string,
): Promise<VercelProjectInfo> {
  const token = process.env.VERCEL_TOKEN;
  if (!token) throw new Error("VERCEL_TOKEN is not set");

  const url = new URL(`${VERCEL_API}/v9/projects/${encodeURIComponent(project)}`);
  if (process.env.VERCEL_TEAM_ID) url.searchParams.set("teamId", process.env.VERCEL_TEAM_ID);

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Vercel project "${project}" returned HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    name?: string;
    nodeVersion?: string;
    rootDirectory?: string | null;
    link?: { type?: string; org?: string; repo?: string; productionBranch?: string };
  };
  const link = data.link;

  return {
    name: data.name ?? project,
    nodeVersion: data.nodeVersion ?? null,
    repo:
      link?.type === "github" && link.org && link.repo
        ? { owner: link.org, name: link.repo, branch: link.productionBranch ?? null }
        : null,
    rootDirectory: data.rootDirectory?.replace(/^\.?\/+|\/+$/g, "") || null,
  };
}

export interface VercelBulletin {
  slug: string;
  title: string;
  url: string;
  updated: Date;
  cve: string | null;
}

function decodeEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

/** Vercel knowledge-base Atom feed -> entries under /kb/bulletin/. */
export function parseBulletinFeed(xml: string): VercelBulletin[] {
  const bulletins: VercelBulletin[] = [];

  for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const url = entry.match(/<link[^>]*href="([^"]+)"/)?.[1];
    const slug = url?.match(/\/kb\/bulletin\/([^/?#]+)/)?.[1];
    const updated = new Date(entry.match(/<updated>([^<]+)<\/updated>/)?.[1] ?? "");
    if (!url || !slug || Number.isNaN(updated.getTime())) continue;

    const title = decodeEntities(entry.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? slug);
    bulletins.push({
      slug,
      title,
      url,
      updated,
      cve: title.match(/CVE-\d{4}-\d{4,}/)?.[0] ?? null,
    });
  }
  return bulletins;
}

export function matchBulletins(
  bulletins: VercelBulletin[],
  now: Date = new Date(),
): AlertCandidate[] {
  const cutoff = now.getTime() - BULLETIN_WINDOW_DAYS * 86_400_000;

  return bulletins
    .filter((bulletin) => bulletin.updated.getTime() >= cutoff)
    .filter((bulletin) => bulletinAppliesToNode(bulletin.title))
    .map((bulletin) => ({
      source: "vercel-bulletin",
      advisoryId: bulletin.slug,
      componentType: "platform",
      componentSlug: "vercel",
      componentName: "Vercel",
      installedVersion: "",
      fixedVersion: null,
      // Bulletins are security notices; surface them like high findings so
      // they clear the default notification threshold, and as critical when
      // they announce remote code execution.
      severity: CRITICAL_BULLETIN.test(bulletin.title) ? "critical" : "high",
      cvssScore: null,
      cve: bulletin.cve,
      title: `Vercel bulletin: ${bulletin.title}`,
      url: bulletin.url,
      activelyExploited: false,
      publishedAt: bulletin.updated,
    }));
}

/**
 * npm packages a bulletin is about: the ones its text links on npmjs.com.
 * Empty when it links none (a platform, runtime or infrastructure notice).
 */
export function bulletinNpmPackages(markdown: string): string[] {
  const names = new Set<string>();
  for (const [, name] of markdown.matchAll(
    /npmjs\.com\/package\/((?:@[a-z0-9._~-]+\/)?[a-z0-9._~-]+)/gi,
  )) {
    names.add(name.toLowerCase().replace(/[.]+$/, ""));
  }
  return [...names];
}

/** "better-auth" and "@better-auth/expo" both belong to the better-auth family. */
function packageFamily(name: string): string {
  return name.startsWith("@") ? name.slice(1).split("/")[0] : name;
}

/**
 * Whether a bulletin about these npm packages concerns an app with these
 * dependencies. A bulletin that names no package applies to every app: the
 * lockfile can't rule it out. A package also matches its scope
 * ("better-auth" covers "@better-auth/*"), since such releases ship together.
 */
export function bulletinAppliesToApp(
  packages: string[],
  components: Pick<InstalledComponent, "slug">[],
): boolean {
  if (packages.length === 0) return true;
  const families = new Set(packages.map(packageFamily));
  return components.some((component) => {
    const slug = component.slug.toLowerCase();
    return packages.includes(slug) || families.has(packageFamily(slug));
  });
}

/** The bulletin's text (Vercel serves each one as Markdown at `<url>.md`). */
export async function fetchBulletinPackages(url: string): Promise<string[]> {
  const response = await fetch(`${url}.md`, {
    headers: { Accept: "text/markdown", "User-Agent": "enigmic-monitor/1.0" },
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Vercel bulletin ${url} returned HTTP ${response.status}`);
  }
  return bulletinNpmPackages(await response.text());
}

export async function fetchVercelBulletins(): Promise<VercelBulletin[]> {
  const response = await fetch(BULLETIN_FEED_URL, {
    headers: { Accept: "application/atom+xml", "User-Agent": "enigmic-monitor/1.0" },
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Vercel bulletin feed returned HTTP ${response.status}`);
  }
  return parseBulletinFeed(await response.text());
}
