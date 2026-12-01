// esbuild → runtime/highlight.min.js (committed; pages never load node_modules).
import { statSync } from "node:fs";
import { join } from "node:path";
import { skillDir } from "./lib.mjs";

const esbuild = await import("esbuild").catch(() => {
  console.error("install devDeps first: bun install (or pnpm / yarn / npm)");
  process.exit(1);
});

const out = join(skillDir, "runtime/highlight.min.js");
await esbuild.build({
  entryPoints: [join(skillDir, "src/highlight.entry.js")],
  bundle: true, minify: true, format: "iife", target: "es2020",
  outfile: out, logLevel: "warning",
});
console.log(`highlight.min.js ${(statSync(out).size / 1024).toFixed(1)} KB`);
