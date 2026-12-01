// Built-in modules only; runs unchanged on node and bun.
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const skillDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const js = () => (process.versions.bun ? "bun" : "node");

export const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.error || r.status !== 0) process.exit(r.status ?? 1);
};
export const runScript = (name, args = [], opts = {}) =>
  run(process.execPath, [join(skillDir, "scripts", name), ...args], opts);
