import { spawn } from "child_process";
import { existsSync } from "fs";
import path from "path";
import type { AuditReport, AuditRunProgress } from "@/lib/types";
import { isDemoMode } from "@/lib/demo/config";

function resolvePythonExecutable(): string {
  if (process.env.AUDIT_PYTHON) return process.env.AUDIT_PYTHON;

  const repoRoot = path.resolve(process.cwd(), "../..");
  const venvPython = path.join(repoRoot, ".venv/bin/python3");
  if (existsSync(venvPython)) return venvPython;

  return "python3";
}

function resolveAuditEnginePath(): string {
  const fromEnv = process.env.AUDIT_ENGINE_PATH;
  if (fromEnv) return fromEnv;

  // apps/web -> repo root -> packages/audit-engine/cli.py
  return path.resolve(process.cwd(), "../../packages/audit-engine/cli.py");
}

export interface AuditOptions {
  baseUrl: string;
  maxPages: number;
  jsBudgetKb: number;
  browserMode: boolean;
  platform: "wordpress" | "webflow" | "generic";
  sitemapUrl?: string | null;
  auditExcludePaths?: string | null;
}

export type AuditProgressCallback = (progress: AuditRunProgress) => void;

export async function runAudit(
  options: AuditOptions,
  onProgress?: AuditProgressCallback,
): Promise<AuditReport> {
  const auditEngine = resolveAuditEnginePath();
  const args = [
    auditEngine,
    options.baseUrl,
    "--json",
    "--max-pages",
    String(options.maxPages),
    "--js-budget",
    String(options.jsBudgetKb),
    "--platform",
    options.platform,
  ];

  if (options.browserMode) {
    args.push("--browser");
  }

  if (options.sitemapUrl) {
    args.push("--sitemap-url", options.sitemapUrl);
  }

  if (options.auditExcludePaths?.trim()) {
    args.push("--exclude-paths", options.auditExcludePaths.trim());
  }

  const stdout = await execPython(args, path.dirname(auditEngine), onProgress);
  return JSON.parse(stdout) as AuditReport;
}

function execPython(
  args: string[],
  cwd: string,
  onProgress?: AuditProgressCallback,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(resolvePythonExecutable(), args, {
      cwd,
      // The demo audits visitor URLs: the engine refuses private addresses.
      env: isDemoMode()
        ? { ...process.env, AUDIT_BLOCK_PRIVATE: "1" }
        : process.env,
    });

    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    proc.stderr.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      stderr += text;

      if (!onProgress) return;

      for (const line of text.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("{")) continue;

        try {
          const payload = JSON.parse(trimmed) as {
            type?: string;
            phase?: AuditRunProgress["phase"];
            message?: string;
            current?: number;
            total?: number;
            currentUrl?: string;
          };

          if (payload.type !== "progress" || !payload.phase) continue;

          onProgress({
            phase: payload.phase,
            message: payload.message,
            current: payload.current,
            total: payload.total,
            currentUrl: payload.currentUrl,
            updatedAt: new Date().toISOString(),
          });
        } catch {
          // Ignore non-JSON stderr lines.
        }
      }
    });

    proc.on("close", (code) => {
      if (code !== 0 && code !== 1) {
        reject(new Error(stderr || `Audit engine exited with code ${code}`));
        return;
      }
      const jsonStart = stdout.indexOf("{");
      if (jsonStart === -1) {
        reject(new Error(stderr || "No JSON output from audit engine"));
        return;
      }
      resolve(stdout.slice(jsonStart));
    });

    proc.on("error", (err) => {
      reject(new Error(`Failed to start audit engine: ${err.message}`));
    });
  });
}
