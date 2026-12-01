// Shared helpers. Plain Node ESM with no dependencies: the same file runs under
// node or bun, on macOS, Linux and Windows, and never assumes a POSIX shell.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The runtime the caller used; docs stay runtime-agnostic. */
export const js = () => (process.versions.bun ? "bun" : "node");

export const skillDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Is this executable on PATH? Asking `--version` is portable; `command -v` is not. */
export function have(cmd) {
  const r = spawnSync(cmd, ["--version"], {
    stdio: "ignore",
    shell: process.platform === "win32", // resolves bun.cmd / npm.cmd
  });
  return r.status === 0;
}

/** Spawn with inherited stdio and fail loudly. Args are never shell-joined. */
export function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.error) {
    console.error(`\n✗ ${cmd}: ${r.error.message}`);
    process.exit(1);
  }
  if (r.status !== 0) process.exit(r.status ?? 1);
}

/** Run a sibling script with the same JS runtime that started this one. */
export function runScript(name, args = [], opts = {}) {
  return run(process.execPath, [join(skillDir, "scripts", name), ...args], opts);
}

export function requireFile(path, hint) {
  if (existsSync(path)) return;
  console.error(`✗ missing ${path}${hint ? `\n  ${hint}` : ""}`);
  process.exit(1);
}
