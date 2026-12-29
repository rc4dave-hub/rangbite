#!/usr/bin/env node
/**
 * Nitro bundles PGLite's JS but not the wasm/data files it reads next to
 * import.meta.url. Without them the preview process crashes on boot whenever
 * DATABASE_URL is unset. Deployed apps with Neon never open these files.
 */
import { copyFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = join(root, "node_modules/@electric-sql/pglite/dist");
const destDir = join(root, ".vercel/output/functions/__server.func/_libs");
const files = ["pglite.data", "pglite.wasm", "initdb.wasm"];

if (!existsSync(destDir)) {
  console.log("[stage-pglite] no function bundle yet, skip");
  process.exit(0);
}

for (const name of files) {
  const from = join(srcDir, name);
  if (!existsSync(from)) {
    console.error("[stage-pglite] missing", from);
    process.exit(1);
  }
  copyFileSync(from, join(destDir, name));
}
console.log("[stage-pglite] staged", files.join(", "));
