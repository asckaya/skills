// Convert every PDF figure in a TeX source dir into web-ready images
// usage: <js> scripts/build_figs.mjs <tex_src_dir> <out_figs_dir> [dpi]
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, extname, basename } from "node:path";
import { spawnSync } from "node:child_process";
import { have } from "./lib.mjs";

const [src, out, dpiArg] = process.argv.slice(2);
if (!src || !out) {
  console.error("usage: <js> scripts/build_figs.mjs <tex_src_dir> <out_figs_dir> [dpi]");
  process.exit(2);
}
const dpi = dpiArg || "160";

if (!have("pdftoppm")) {
  console.error("✗ need poppler (pdftoppm) — brew install poppler | apt install poppler-utils | scoop install poppler");
  process.exit(1);
}
const im = have("magick") ? "magick" : have("convert") ? "convert" : null;
if (!im) {
  console.error("✗ need ImageMagick (magick or convert) — brew install imagemagick | apt install imagemagick");
  process.exit(1);
}

const call = (cmd, args) => spawnSync(cmd, args, { encoding: "utf8" });
const ok = (r) => r.status === 0;
const outPath = (name) => join(out, name);

mkdirSync(out, { recursive: true });
const files = readdirSync(src);
const pdfs = files.filter((f) => extname(f).toLowerCase() === ".pdf");
const rasters = files.filter((f) => /\.(png|jpe?g)$/i.test(f));

for (const file of pdfs) {
  const base = basename(file, extname(file));
  const tmp = mkdtempSync(join(tmpdir(), "figs-"));
  const shot = call("pdftoppm", ["-png", "-r", dpi, "-aa", "yes", "-aaVector", "yes", join(src, file), join(tmp, "p")]);
  if (!ok(shot)) {
    console.log(`SKIP ${file}`);
    rmSync(tmp, { recursive: true, force: true });
    continue;
  }
  for (const img of readdirSync(tmp).filter((f) => f.startsWith("p-") && f.endsWith(".png"))) {
    const path = join(tmp, img);
    const size = call(im, ["identify", "-format", "%[fx:w*h]", path]);
    const pixels = parseInt(String(size.stdout || "0"), 10) || 0;
    // very large rasters are usually photos: jpg keeps them small
    if (pixels > 1_500_000) {
      call(im, [path, "-strip", "-resize", "1100x>", "-quality", "88", outPath(`${base}.jpg`)]);
      rmSync(path, { force: true });
    } else {
      call(im, [path, "-strip", "-resize", "1600x>", "-define", "png:compression-level=9", outPath(`${base}.png`)]);
      rmSync(path, { force: true });
    }
  }
  rmSync(tmp, { recursive: true, force: true });
}

// raster sources that already live in the package
for (const file of rasters) {
  const path = join(src, file);
  if (extname(file).toLowerCase() === ".png") {
    call(im, [path, "-strip", "-resize", "1600x>", "-define", "png:compression-level=9", outPath(file)]);
  } else {
    call(im, [path, "-strip", "-resize", "1600x>", "-quality", "88", outPath(basename(file, extname(file)) + ".jpg")]);
  }
}

console.log(`done -> ${out}`);
for (const f of readdirSync(out).sort()) {
  if (existsSync(outPath(f))) console.log(`  ${f.padEnd(40)} ${(statSync(outPath(f)).size / 1024).toFixed(0)} KB`);
}
