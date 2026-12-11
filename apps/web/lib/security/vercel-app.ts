import { fetchRepoFile } from "@/lib/security/github";
import { parseNpmLock, parsePnpmLock } from "@/lib/security/lockfile";
import type { InstalledComponent } from "@/lib/security/types";
import { fetchVercelProject, type VercelProjectInfo } from "@/lib/security/vercel";

export interface VercelAppInventory {
  project: VercelProjectInfo;
  /** Runtime dependencies (direct and transitive), from the lockfile on the production branch. */
  components: InstalledComponent[];
  /** `engines.node` from the app's package.json, if any. */
  enginesNode: string | null;
}

function join(dir: string | null, file: string): string {
  return dir ? `${dir}/${file}` : file;
}

/**
 * Resolve a Vercel project to its GitHub repo (via the Vercel API) and read
 * the app's lockfile there. Monorepos keep one pnpm lockfile at the root with
 * the app as an importer keyed by its directory (the project's Root Directory).
 */
export async function loadVercelApp(projectName: string): Promise<VercelAppInventory> {
  const project = await fetchVercelProject(projectName);
  if (!project.repo) {
    throw new Error(`Vercel project "${projectName}" is not linked to a GitHub repo`);
  }
  const { owner, name, branch } = project.repo;
  const dir = project.rootDirectory;
  const read = (path: string) => fetchRepoFile(owner, name, path, branch);

  let components: InstalledComponent[] | null = null;

  const rootPnpm = await read("pnpm-lock.yaml");
  if (rootPnpm != null) {
    components = parsePnpmLock(rootPnpm, dir ?? ".");
  }
  if (components == null && dir) {
    const appPnpm = await read(join(dir, "pnpm-lock.yaml"));
    if (appPnpm != null) components = parsePnpmLock(appPnpm, ".");
  }
  if (components == null) {
    const npmLock =
      (await read(join(dir, "package-lock.json"))) ??
      (dir ? await read("package-lock.json") : null);
    if (npmLock != null) components = parseNpmLock(npmLock);
  }
  if (components == null) {
    throw new Error(
      `No pnpm or npm lockfile found for ${owner}/${name}${dir ? ` (${dir})` : ""}` +
        (process.env.GITHUB_TOKEN ? "" : ": set GITHUB_TOKEN for private repos"),
    );
  }

  let enginesNode: string | null = null;
  const pkg = await read(join(dir, "package.json"));
  if (pkg) {
    const engines = (JSON.parse(pkg) as { engines?: { node?: unknown } }).engines;
    enginesNode = typeof engines?.node === "string" ? engines.node : null;
  }

  return { project, components, enginesNode };
}
