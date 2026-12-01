#!/usr/bin/env node
/**
 * bundle.mjs — turn a walkthrough page into ONE self-contained .html file.
 *
 *   node scripts/bundle.mjs html/<topic>/index.html
 *   bun  scripts/bundle.mjs html/<topic>/index.html -o /tmp/page.html
 *
 * Inlines every local resource the page reaches for:
 *   <link rel="stylesheet">  → <style>, with its url() (fonts) turned into data: URIs
 *   <script src>            → inline <script> (deferred ones are moved to just before </body>)
 *   <img src|srcset>, <source src|srcset>, <video poster>, favicons, style="url()"
 * Never fetches anything: remote http(s) refs are reported and left alone.
 *
 * @font-face blocks are trimmed to their .woff2 source (every browser since 2016 reads it),
 * which is what keeps a page with 25 figures under ~3 MB. Pass --no-font-trim to keep the
 * woff/ttf fallbacks.
 *
 * Exit codes: 0 ok · 1 leftover external refs · 2 bad usage · 3 missing local asset
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from "node:fs";
import { dirname, join, resolve, relative, extname, basename } from "node:path";

/* ------------------------------------------------------------------ args --- */
const argv = process.argv.slice(2);
const flag = (f) => argv.includes(f);
const opt = (f, d = null) => {
  const i = argv.indexOf(f);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("-") ? argv[i + 1] : d;
};
const OUT_ARG = opt("-o");
const page = argv.find((a) => !a.startsWith("-") && a !== OUT_ARG);
if (!page || flag("-h") || flag("--help")) {
  console.log(`usage: ${basename(process.argv[1])} <page.html> [-o out.html] [--no-font-trim] [--allow-missing] [-q]`);
  process.exit(2);
}
if (!existsSync(page)) {
  console.error(`✗ no such page: ${page}`);
  process.exit(2);
}

const PAGE = resolve(page);
const ROOT = dirname(PAGE);
const OUT = resolve(OUT_ARG ?? join(ROOT, "dist", `${basename(ROOT)}.html`));
const FONT_TRIM = !flag("--no-font-trim");
const ALLOW_MISSING = flag("--allow-missing");
const QUIET = flag("-q");

/* --------------------------------------------------------------- helpers --- */
const MIME = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".avif": "image/avif", ".gif": "image/gif", ".svg": "image/svg+xml", ".ico": "image/x-icon",
  ".mp4": "video/mp4", ".webm": "video/webm", ".ogg": "audio/ogg", ".mp3": "audio/mpeg",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf",
  ".json": "application/json", ".pdf": "application/pdf", ".css": "text/css", ".js": "text/javascript",
};
const mimeOf = (p) => MIME[extname(p).toLowerCase()] ?? "application/octet-stream";
const kb = (n) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;
const decode = (s) =>
  s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

/** data:/http(s)/protocol-relative/anchor → not ours to inline. */
const isRemote = (u) => /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(u) || u.startsWith("#");

const missing = new Map();     // absPath → first URL that pointed at it
const reported = new Set();    // absPath already counted in the size report
const report = [];             // { kind, from, bytes }
const cached = new Map();      // absPath → data: URI

function asset(absPath, kind, from) {
  if (!existsSync(absPath) || !statSync(absPath).isFile()) {
    if (!missing.has(absPath)) missing.set(absPath, from);
    return null;
  }
  const entry = { absPath, bytes: statSync(absPath).size };
  if (!reported.has(absPath)) {
    reported.add(absPath);
    report.push({ kind, from, bytes: entry.bytes });
  }
  return entry;
}

function dataUri(absPath) {
  const hit = cached.get(absPath);
  if (hit) return hit;
  const uri = `data:${mimeOf(absPath)};base64,${readFileSync(absPath).toString("base64")}`;
  cached.set(absPath, uri);
  return uri;
}

/** Resolve a page-relative URL to an absolute path, or null when it is not ours. */
function localPath(url, baseDir) {
  const u = decode(url).split("?")[0].split("#")[0].trim();
  if (!u || isRemote(u)) return null;
  return resolve(baseDir, u);
}

/* ------------------------------------------------------------- CSS inline --- */
function processCss(css, baseDir) {
  if (FONT_TRIM) {
    // one @font-face block never nests braces; its src is a comma-separated url() list
    css = css.replace(/@font-face\s*\{[^}]*\}/g, (block) => {
      const m = block.match(/src\s*:\s*([^;}]+)/i);
      if (!m) return block;
      const parts = m[1].split(/,(?=\s*url\()/);
      const woff2 = parts.filter((p) => /\.woff2\b/i.test(p));
      if (!woff2.length || woff2.length === parts.length) return block;
      return block.replace(m[0], `src:${woff2.join(",")}`);
    });
  }

  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (whole, _q, raw) => {
    const abs = localPath(raw, baseDir);
    if (!abs) return whole;
    const entry = asset(abs, "css url()", raw);
    if (!entry) return whole;
    return `url("${dataUri(abs)}")`;
  });
}

/* ------------------------------------------------------------------ page --- */
// Pages document their own markup inside <pre>/<code>; those snippets must survive verbatim.
const MASKED = [];
const mask = (s) =>
  s.replace(/<(pre|code)\b[^>]*>[\s\S]*?<\/\1>/gi, (m) => `\u0000${MASKED.push(m) - 1}\u0000`);
const unmask = (s) => s.replace(/\u0000(\d+)\u0000/g, (_w, i) => MASKED[+i]);

let html = mask(readFileSync(PAGE, "utf8"));
const orphanScripts = [];   // deferred/async <script>s, re-appended at </body>

const attrRe = (name) => new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i");
const getAttr = (tag, name) => {
  const m = tag.match(attrRe(name));
  return m ? (m[2] ?? m[3]) : null;
};

const mapSrc = (url) => {
  const abs = localPath(url, ROOT);
  if (!abs) return null;
  const entry = asset(abs, "image", url);
  return entry ? dataUri(abs) : null;
};

const mapSrcset = (val) => {
  let touched = false;
  const out = val.split(",").map((part) => {
    const m = part.trim().match(/^(\S+)(\s+.+)?$/);
    if (!m) return part;
    const next = mapSrc(m[1]);
    if (next == null) return part;
    touched = true;
    return next + (m[2] ?? "");
  });
  return touched ? out.join(", ") : null;
};

// 1) <link rel="stylesheet"> → <style>; icons → data URI
html = html.replace(/<link\b[^>]*>/gi, (tag) => {
  const href = getAttr(tag, "href");
  if (!href) return tag;
  const rel = (getAttr(tag, "rel") ?? "").toLowerCase();
  if (rel.includes("stylesheet")) {
    const abs = localPath(href, ROOT);
    if (!abs) return tag;
    const entry = asset(abs, "stylesheet", href);
    if (!entry) return tag;
    const css = processCss(readFileSync(abs, "utf8"), dirname(abs));
    return `<style data-inline="${href}">\n${css}\n</style>`;
  }
  if (rel.includes("icon")) {
    const abs = localPath(href, ROOT);
    if (abs) {
      const entry = asset(abs, "icon", href);
      if (entry) return tag.replace(attrRe("href"), () => `href="${dataUri(abs)}"`);
    }
  }
  return tag;
});

// 2) media tags: src / srcset / poster
html = html.replace(/<(img|source|video|audio|track)\b[^>]*>/gi, (tag) =>
  tag
    .replace(attrRe("src"), (whole) => {
      const next = mapSrc(getAttr(tag, "src"));
      return next == null ? whole : `src="${next}"`;
    })
    .replace(attrRe("srcset"), (whole) => {
      const next = mapSrcset(getAttr(tag, "srcset"));
      return next == null ? whole : `srcset="${next}"`;
    })
    .replace(attrRe("poster"), (whole) => {
      const next = mapSrc(getAttr(tag, "poster"));
      return next == null ? whole : `poster="${next}"`;
    }),
);

// 3) inline style="" and <style> blocks written by hand (not the ones step 1 produced)
html = html.replace(/style\s*=\s*("([^"]*)"|'([^']*)')/gi, (whole, _q, dq, sq) => {
  const before = dq ?? sq;
  const after = processCss(before, ROOT);
  return after === before ? whole : `style="${after}"`;
});
html = html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_w, open, css, close) =>
  /\bdata-inline\s*=/.test(open) ? _w : `${open}${processCss(css, ROOT)}${close}`,
);

// 4) <script src> → inline; deferred/async ones are parked until </body>.
//    Scripts go in last: their bodies must never be re-read by the tag regexes above.
html = html.replace(/<script\b[^>]*\bsrc\s*=\s*("([^"]*)"|'([^']*)')[^>]*>\s*<\/script>/gi, (tag) => {
  const src = getAttr(tag, "src");
  const abs = localPath(src, ROOT);
  if (!abs) return tag;
  const entry = asset(abs, "script", src);
  if (!entry) return tag;
  const code = readFileSync(abs, "utf8").replace(/<\/script/gi, "<\\/script");
  const open = tag
    .match(/^<script\b[^>]*>/i)[0]                     // the opening tag only; tag also holds </script>
    .replace(/\s*\bsrc\s*=\s*("[^"]*"|'[^']*')/i, "")
    .replace(/\s*\b(defer|async)\b/gi, "")
    .replace(/^<script/i, `<script data-inline="${src}"`);
  const inline = `${open}\n${code}\n</script>`;
  if (/\b(defer|async)\b/i.test(tag)) {
    orphanScripts.push(inline);   // run after the body is parsed, like the original
    return "";
  }
  return inline;
});

// 5) deferred scripts land just before </body>, in their original order
if (orphanScripts.length) {
  html = html.replace(/<\/body>/i, () => `${orphanScripts.join("\n")}\n</body>`);
}

/* ------------------------------------------------------------ self-check --- */
// scan the masked markup only: <pre>/<code> samples and script bodies legitimately
// contain src="…" strings that are examples, not requests
const markup = html
  .replace(/(<script\b[^>]*>)[\s\S]*?(<\/script>)/gi, "$1$2")
  .replace(/(<style\b[^>]*>)[\s\S]*?(<\/style>)/gi, "$1$2");
const missingUrls = new Set([...missing.values()]);
const leaks = [
  ...new Set(
    [...markup.matchAll(/\b(src|href|srcset|poster)\s*=\s*"([^"]+)"/g)].flatMap((m) =>
      m[1].toLowerCase() === "srcset"
        ? m[2].split(",").map((s) => s.trim().split(/\s+/)[0])   // srcset: url [descriptor]
        : [m[2]],                                                 // never split a data: URI
    ),
  ),
].filter(
  (u) =>
    u && !u.startsWith("#") && !u.startsWith("data:") && !u.startsWith("mailto:") &&
    !(ALLOW_MISSING && missingUrls.has(u)),          // already reported once as missing
);

html = unmask(html);

/* ---------------------------------------------------------------- write --- */
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, html);

const bytes = Buffer.byteLength(html);
if (!QUIET) {
  const rows = report.map((r) => [r.kind, r.from, kb(r.bytes)]);
  const width = Math.max(8, ...rows.map((r) => r[1].length));
  for (const [kind, from, size] of rows.slice(0, 40))
    console.log(`  ${kind.padEnd(10)} ${from.padEnd(width)} ${size.padStart(9)}`);
  if (rows.length > 40) console.log(`  … ${rows.length - 40} more`);
  console.log(`  ${"─".repeat(width + 22)}`);
  console.log(`  inlined    ${report.length} files · ${kb(report.reduce((a, r) => a + r.bytes, 0))}`);
  console.log(`  → ${relative(process.cwd(), OUT) || OUT}  ${kb(bytes)}`);
}

let bad = 0;
if (missing.size) {
  console.error(`\n${ALLOW_MISSING ? "!" : "✗"} ${missing.size} missing local asset(s):`);
  for (const [p, from] of [...missing].slice(0, 10)) console.error(`    ${relative(ROOT, p)}  ← ${from}`);
  if (!ALLOW_MISSING) bad = 3;
}
if (leaks.length) {
  console.error(`\n✗ ${leaks.length} reference(s) still point outside the file:`);
  for (const u of leaks.slice(0, 10)) console.error(`    ${u.length > 96 ? u.slice(0, 93) + "…" : u}`);
  bad = 1;
}
if (!bad)
  console.log(
    missing.size
      ? "  ! built, but not standalone: the files above are still relative refs\n"
      : "  ✓ single file — nothing left to fetch\n",
  );
process.exit(bad);
