#!/usr/bin/env node
import { createRequire } from "node:module";
import { spawn } from "node:child_process";

const require = createRequire(import.meta.url);
const lighthouseCli = require.resolve("lighthouse/cli/index.js");

const url = process.argv[2];
if (!url) {
  console.error("Usage: node lighthouse-cli.mjs <url>");
  process.exit(2);
}

const args = [
  lighthouseCli,
  url,
  "--output=json",
  "--output-path=stdout",
  "--quiet",
  "--chrome-flags=--headless --no-sandbox --disable-gpu",
  "--only-categories=performance,accessibility,best-practices,seo",
];

const proc = spawn(process.execPath, args, {
  stdio: ["ignore", "pipe", "pipe"],
});

let stdout = "";
let stderr = "";

proc.stdout.on("data", (chunk) => {
  stdout += chunk.toString();
});

proc.stderr.on("data", (chunk) => {
  stderr += chunk.toString();
});

proc.on("close", (code) => {
  if (code !== 0) {
    console.error(stderr.trim() || `Lighthouse exited with code ${code}`);
    process.exit(code ?? 1);
  }

  const jsonStart = stdout.indexOf("{");
  if (jsonStart === -1) {
    console.error(stderr.trim() || "Lighthouse returned no JSON output");
    process.exit(1);
  }

  process.stdout.write(stdout.slice(jsonStart));
});

proc.on("error", (err) => {
  console.error(`Failed to start Lighthouse: ${err.message}`);
  process.exit(1);
});
