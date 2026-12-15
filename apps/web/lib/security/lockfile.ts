import { parse as parseYaml } from "yaml";
import type { InstalledComponent } from "@/lib/security/types";

// The app's runtime dependencies are checked, direct and transitive (the
// whole production graph ships). Dev dependencies are skipped. A transitive
// package is named after the direct dependency that pulls it in, e.g.
// "zod (via @enigmic-co/contracts)", so the alert says what to update.

function npmComponent(name: string, version: string, via?: string): InstalledComponent {
  return {
    type: "npm",
    slug: name,
    name: via ? `${name} (via ${via})` : name,
    version,
    active: true,
  };
}

/** "15.5.28(@opentelemetry/api@1.9.1)(react@19.2.8)" -> "15.5.28" */
function stripPeerSuffix(version: string): string {
  const index = version.indexOf("(");
  return index === -1 ? version : version.slice(0, index);
}

function isRegistryVersion(version: string): boolean {
  return /^\d+\.\d+/.test(version);
}

type DepMap = Record<string, { version?: string } | string>;

interface PnpmLock {
  importers?: Record<string, { dependencies?: DepMap; optionalDependencies?: DepMap }>;
  dependencies?: DepMap;
  optionalDependencies?: DepMap;
  /** v9: resolved graph, keyed "name@version(peers)". */
  snapshots?: Record<string, PnpmNode | null>;
  /** v6-v8: graph keyed "/name@version(peers)". */
  packages?: Record<string, PnpmNode | null>;
}

interface PnpmNode {
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  dev?: boolean;
}

function depVersion(raw: { version?: string } | string | undefined): string {
  return typeof raw === "string" ? raw : raw?.version ?? "";
}

/** posix join + normalise for importer paths ("apps/web" + "../../packages/x"). */
function joinImporter(base: string, rel: string): string {
  const parts = base === "." ? [] : base.split("/");
  for (const part of rel.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.length ? parts.join("/") : ".";
}

/**
 * pnpm-lock.yaml (v6+): production dependencies of `importers[<dir>]`, then
 * everything they resolve to in the lockfile graph. Workspace packages
 * (`link:`) are followed through their own importer entries.
 * `importer` is the app's directory relative to the lockfile ("." for root).
 */
export function parsePnpmLock(
  text: string,
  importer: string,
): InstalledComponent[] | null {
  const lock = parseYaml(text) as PnpmLock | null;
  if (!lock) return null;

  const importerDeps = (dir: string) => {
    const entry = lock.importers?.[dir] ?? (dir === "." ? lock : undefined);
    if (!entry) return null;
    return { ...entry.dependencies, ...entry.optionalDependencies };
  };
  const nodeFor = (key: string): PnpmNode | null | undefined =>
    lock.snapshots?.[key] ?? lock.packages?.[`/${key}`];

  const root = importerDeps(importer);
  if (!root) return null;

  const components: InstalledComponent[] = [];
  const seenNodes = new Set<string>();
  const seenImporters = new Set<string>([importer]);
  // [importer dir the dep is declared in (null inside the graph), name, version, via]
  const queue: [string | null, string, string, string | undefined][] = Object.entries(
    root,
  ).map(([name, raw]) => [importer, name, depVersion(raw), undefined]);

  while (queue.length > 0) {
    const [dir, name, rawVersion, via] = queue.shift()!;

    if (rawVersion.startsWith("link:")) {
      if (dir == null) continue;
      const target = joinImporter(dir, rawVersion.slice("link:".length));
      if (seenImporters.has(target)) continue;
      seenImporters.add(target);
      for (const [depName, depRaw] of Object.entries(importerDeps(target) ?? {})) {
        queue.push([target, depName, depVersion(depRaw), via ?? name]);
      }
      continue;
    }

    // Aliased deps ("string-width-cjs": "string-width@4.2.3") name the real package.
    let pkg = name;
    let version = rawVersion;
    const alias = /^(@?[^@(]+)@(\d.*)$/.exec(rawVersion);
    if (alias) [, pkg, version] = alias;

    const key = `${pkg}@${version}`;
    if (seenNodes.has(key)) continue;
    seenNodes.add(key);

    const plain = stripPeerSuffix(version);
    if (isRegistryVersion(plain)) components.push(npmComponent(pkg, plain, via));

    const node = nodeFor(key);
    for (const [depName, depVersionText] of Object.entries({
      ...node?.dependencies,
      ...node?.optionalDependencies,
    })) {
      queue.push([null, depName, depVersionText, via ?? pkg]);
    }
  }
  return components;
}

/**
 * package-lock.json (v2/v3): every installed package that isn't dev-only.
 * Nested installs ("node_modules/a/node_modules/b") are attributed to their
 * top-level parent; hoisted transitive ones are marked "transitive".
 */
export function parseNpmLock(text: string): InstalledComponent[] | null {
  const lock = JSON.parse(text) as {
    packages?: Record<
      string,
      {
        version?: string;
        name?: string;
        dev?: boolean;
        devOptional?: boolean;
        link?: boolean;
        dependencies?: Record<string, string>;
        optionalDependencies?: Record<string, string>;
      }
    >;
  };
  const packages = lock.packages;
  if (!packages?.[""]) return null;

  const direct = new Set(
    Object.keys({ ...packages[""].dependencies, ...packages[""].optionalDependencies }),
  );
  const components: InstalledComponent[] = [];
  const seen = new Set<string>();
  for (const [path, entry] of Object.entries(packages)) {
    if (!path.includes("node_modules/") || entry.dev || entry.devOptional || entry.link) {
      continue;
    }
    const segments = path.split("node_modules/").slice(1).map((s) => s.replace(/\/$/, ""));
    const name = entry.name ?? segments[segments.length - 1];
    const version = entry.version ?? "";
    if (!isRegistryVersion(version) || seen.has(`${name}@${version}`)) continue;
    seen.add(`${name}@${version}`);

    const via =
      segments.length > 1
        ? segments[0]
        : direct.has(name)
          ? undefined
          : "transitive";
    components.push(
      via === "transitive"
        ? { ...npmComponent(name, version), name: `${name} (transitive)` }
        : npmComponent(name, version, via),
    );
  }
  return components;
}
