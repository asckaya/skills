// Install the runtime into <out>/assets and seed the style guide once.
// usage: <js> scripts/build.mjs            (CODE_TRAIL_OUT overrides ./html)
import { copyFileSync, existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { skillDir } from "./lib.mjs";

const out = resolve(process.env.CODE_TRAIL_OUT || join(process.cwd(), "html"));
mkdirSync(join(out, "assets"), { recursive: true });
for (const f of ["style.css", "app.js", "highlight.min.js"]) {
  copyFileSync(join(skillDir, "runtime", f), join(out, "assets", f));
}
const guide = join(out, "style-guide.html");
if (!existsSync(guide)) writeFileSync(guide, readFileSync(join(skillDir, "src/style-guide.html")));
console.log(`assets -> ${join(out, "assets")}`);
