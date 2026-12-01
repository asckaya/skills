// Static gate: structure, anchors, and (with --repo) every quoted line.
// usage: <js> scripts/qa_static.mjs <index.html> [--repo <clone>] [--strict]
import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const page = argv.find((a) => !a.startsWith("--"));
const strict = argv.includes("--strict");
const repoArg = argv.includes("--repo") ? argv[argv.indexOf("--repo") + 1] : process.env.CODE_TRAIL_REPO;
const repo = repoArg ? path.resolve(repoArg.replace(/^~(?=$|\/)/, process.env.HOME || "")) : null;

if (!page) {
  console.error("usage: <js> scripts/qa_static.mjs <index.html> [--repo <clone>] [--strict]");
  process.exit(2);
}

const html = fs.readFileSync(page, "utf8");
const root = path.dirname(path.resolve(page));
const errs = [];
const warns = [];

const VOID = new Set("meta link br img hr input source area base col embed param track wbr path circle line rect polyline polygon ellipse stop use animate".split(" "));
const LANGS = new Set("bash c cpp csharp diff dockerfile go ini java javascript json kotlin latex makefile markdown plaintext protobuf python ruby rust sql typescript xml yaml text".split(" "));

const unescape = (s) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

/* ---------- E1 head ---------- */
for (const [re, msg] of [
  [/<meta charset/i, "missing <meta charset>"],
  [/name="viewport"/i, "missing viewport"],
  [/<html lang="/i, "missing <html lang>"],
  [/<title>[^<]+<\/title>/i, "missing <title>"],
]) if (!re.test(html)) errs.push("E1 " + msg);

/* ---------- E2 balance ---------- */
const body = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "");
const stack = [];
const tagRe = /<(\/?)([a-zA-Z][\w:-]*)((?:'[^']*'|"[^"]*"|[^>'"])*)>/g;
let m;
while ((m = tagRe.exec(body))) {
  const [, close, rawName, attrs] = m;
  const name = rawName.toLowerCase();
  if (VOID.has(name) || /\/\s*$/.test(attrs)) continue;
  if (!close) stack.push(name);
  else if (stack[stack.length - 1] === name) stack.pop();
  else {
    errs.push(`E2 </${name}> does not match <${stack[stack.length - 1] || "none"}>`);
    stack.pop();
  }
}
for (const t of stack) errs.push(`E2 unclosed <${t}>`);

/* ---------- E3 ids / anchors ---------- */
const ids = [...html.matchAll(/id="([^"]+)"/g)].map((x) => x[1]);
const seen = new Set();
for (const id of ids) {
  if (seen.has(id)) errs.push(`E3 duplicate id: ${id}`);
  seen.add(id);
}
for (const a of new Set([...html.matchAll(/href="#([^"]+)"/g)].map((x) => x[1]))) {
  if (a && !seen.has(a)) errs.push(`E3 anchor targets missing id: #${a}`);
}

/* ---------- E4 images ---------- */
for (const src of [...html.matchAll(/<img[^>]+src="([^"]+)"/g)].map((x) => x[1])) {
  if (/^(https?:|data:)/.test(src)) continue;
  if (!fs.existsSync(path.resolve(root, src))) errs.push(`E4 missing image: ${src}`);
}

/* ---------- E7 forbidden ---------- */
const scan = html.replace(/<pre\b[\s\S]*?<\/pre>/g, "");
if (scan.includes("scrollIntoView")) errs.push("E7 scrollIntoView found; move nav.scrollTop instead");
for (const [ch, name] of [["\u2016", "U+2016 ‖"], ["\u2225", "U+2225 ∥"]]) {
  if (scan.includes(ch)) errs.push(`E7 ${name} has no glyph in CJK fonts; use ASCII ||`);
}
if (/border-left:\s*3px solid/.test(scan)) warns.push("E7 leftover border-left 3px (old side-bar aside)");

/* ---------- E11 portability ---------- */
for (const mm of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
  const u = mm[1];
  if (/^(#|mailto:|data:)/.test(u)) continue;
  if (/^(\/Users\/|\/home\/|\/var\/|\/opt\/|[A-Za-z]:\\\\|file:\/\/)/.test(u)) errs.push(`E11 absolute path in href/src: ${u}`);
  else if (/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u)) errs.push(`E11 localhost URL in href/src: ${u}`);
  else if (/^https?:\/\//.test(u) && /<(link|script|img)[^>]*$/.test(html.slice(Math.max(0, mm.index - 200), mm.index))) warns.push(`E11 remote resource (page must work offline): ${u}`);
}

/* ---------- code blocks ---------- */
const blocks = [...html.matchAll(/<pre\b[^>]*>\s*<code\b([^>]*)>([\s\S]*?)<\/code>\s*<\/pre>/g)];
if (!blocks.length) warns.push("C1 no <pre><code> block found — is this a code page?");

function codefileBefore(pos) {
  const back = html.slice(Math.max(0, pos - 1400), pos);
  const at = back.lastIndexOf('class="codefile"');
  if (at < 0) return null;
  const tagEnd = back.indexOf(">", at);
  const tag = back.slice(back.lastIndexOf("<", at), tagEnd + 1);
  const src = /\bdata-src="([^"]+)"/.exec(tag);
  const after = back.slice(tagEnd + 1);
  const p = /class="path">([^<]+)</.exec(after);
  return { ref: (src ? src[1] : p ? p[1] : "").trim(), tag };
}

function verify(ref, text) {
  const rm = /^(?:\.\/)?(.+?):(\d+)(?:-(\d+))?$/.exec(ref);
  if (!rm) {
    errs.push(`C3 ${ref || "(no ref)"}: source must look like path/to/file.py:120-148`);
    return;
  }
  const [, rel, a, b] = rm;
  const full = path.join(repo, rel);
  if (!fs.existsSync(full)) { warns.push(`C8 no such file in --repo: ${rel}`); return; }
  const lines = fs.readFileSync(full, "utf8").split(/\r?\n/);
  if (+b > lines.length || +a < 1 || +b < +a) {
    errs.push(`C7 ${ref}: out of range (${lines.length} lines in ${rel})`);
    return;
  }
  const window = lines.slice(+a - 1, +b).map((l) => l.trim());
  const quoted = unescape(text).split("\n").map((l) => l.split("\u27f5")[0].trim()).filter((l) => l && l !== "\u2026" && l !== "...");
  for (const [i, q] of quoted.entries()) {
    if (!window.includes(q)) {
      warns.push(`C7 ${ref}: quoted line ${i + 1} not found in source: ${q.slice(0, 60)}`);
      break;
    }
  }
}

for (const [i, blk] of blocks.entries()) {
  const attrs = blk[1];
  const text = blk[2];
  const label = `@${i + 1}`;
  const lang = /\bdata-lang="([^"]+)"/.exec(attrs);
  if (!lang) errs.push(`C1 ${label}: <code> needs data-lang="python" (the highlighter keys on it)`);
  else if (!LANGS.has(lang[1].toLowerCase())) warns.push(`C4 ${label}: data-lang=${lang[1]} is not in the shipped bundle (renders plain)`);
  if (/<span/i.test(text)) errs.push(`C2 ${label}: hand-written <span> inside code; write plain text and let the runtime highlight it`);
  const cf = codefileBefore(blk.index);
  if (!cf) { errs.push(`C1 ${label}: <pre> must sit inside <div class="codefile">`); continue; }
  if (!cf.ref || !/:\d+/.test(cf.ref)) errs.push(`C3 ${label}: .codefile needs data-src="path/file.py:120-148" (or .fn .path)`);
  const n = text.replace(/\n$/, "").split("\n").length;
  if (n > 48) warns.push(`C6 ${label}: ${n} lines in one block; split it and keep each excerpt single-purpose`);
  if (text.includes("\u27f5") && !/data-annotated/.test(cf.tag)) errs.push(`C5 ${label}: inline \u27f5 annotation needs data-annotated on the .codefile`);
  if (repo && cf.ref) verify(cf.ref, text);
}

/* ---------- E9 captions ---------- */
for (const mm of html.matchAll(/<table\b/g)) {
  const win = html.slice(Math.max(0, mm.index - 400), mm.index + 3200);
  if (!win.includes("tbl-cap")) warns.push(`E9 table without a .tbl-cap source line @${mm.index}`);
}

/* ---------- E10 xrefs ---------- */
const heads = new Set([...html.matchAll(/<h[23][^>]*><span class="sn">(\d+(?:\.\d+)?)<\/span>/g)].map((x) => x[1]));
for (const ref of new Set([...html.matchAll(/(?:see|见)\s*<b>?(\d+(?:\.\d+)?)\s*(?:节|章)/g)].map((x) => x[1]))) {
  if (!heads.has(ref)) warns.push(`E10 cross-reference to missing section: ${ref}`);
}

/* ---------- W1 CJK spacing ---------- */
const miss = html.match(/[\u4e00-\u9fff][A-Za-z0-9]/g) || [];
if (miss.length > 8) warns.push(`W1 ~${miss.length} places missing a space between CJK and Latin (e.g. ${miss.slice(0, 5).join(" ")})`);

/* ---------- report ---------- */
const refs = blocks.map((b) => codefileBefore(b.index)?.ref).filter(Boolean);
console.log(`\n${"=".repeat(58)}\n${page}`);
console.log(`  h2=${(html.match(/<h2/g) || []).length}  h3=${(html.match(/<h3/g) || []).length}  table=${(html.match(/<table/g) || []).length}  code=${blocks.length}  refs=${refs.length}  KB=${Math.round(Buffer.byteLength(html) / 1024)}`);
if (repo) console.log(`  repo=${repo}`);
console.log("=".repeat(58));
if (errs.length) { console.log(`\n✗ ERROR (${errs.length})`); errs.slice(0, 30).forEach((e) => console.log("  " + e)); }
if (warns.length) { console.log(`\n! WARN (${warns.length})`); warns.slice(0, 20).forEach((w) => console.log("  " + w)); }
const ok = !errs.length && (!strict || !warns.length);
console.log("\n" + (ok ? "✓ PASS" : "✗ FAIL") + "\n");
process.exit(ok ? 0 : 1);
