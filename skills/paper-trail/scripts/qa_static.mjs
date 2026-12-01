// Static gate: structure, figures, equations, captions, cross-references.
// usage: <js> scripts/qa_static.mjs <index.html> [--strict]
import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const page = argv.find((a) => !a.startsWith("--"));
const strict = argv.includes("--strict");
if (!page) {
  console.error("usage: <js> scripts/qa_static.mjs <index.html> [--strict]");
  process.exit(2);
}

const html = fs.readFileSync(page, "utf8");
const root = path.dirname(path.resolve(page));
const errs = [];
const warns = [];

const VOID = new Set("meta link br img hr input source area base col embed param track wbr path circle line rect polyline polygon ellipse stop use animate".split(" "));
const SRC_LABEL = /(Fig\.|Figure|Table|本文推算|本页绘制|本页整理|原文|§)/;

/* E1 head */
for (const [re, msg] of [[/<meta charset/i, "missing <meta charset>"], [/name="viewport"/i, "missing viewport"],
  [/<html lang="/i, "missing <html lang>"], [/<title>[^<]+<\/title>/i, "missing <title>"]]) if (!re.test(html)) errs.push("E1 " + msg);

/* E2 balance */
const body = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "");
const stack = [];
for (const m of body.matchAll(/<(\/?)([a-zA-Z][\w:-]*)((?:'[^']*'|"[^"]*"|[^>'"])*)>/g)) {
  const [, close, raw, attrs] = m;
  const tag = raw.toLowerCase();
  if (VOID.has(tag) || /\/\s*$/.test(attrs)) continue;
  if (!close) stack.push(tag);
  else if (stack[stack.length - 1] === tag) stack.pop();
  else { errs.push(`E2 </${tag}> does not match <${stack[stack.length - 1] || "none"}>`); stack.pop(); }
}
for (const t of stack) errs.push(`E2 unclosed <${t}>`);

/* E3 ids / anchors */
const ids = new Set();
for (const [, id] of html.matchAll(/id="([^"]+)"/g)) {
  if (ids.has(id)) errs.push(`E3 duplicate id: ${id}`);
  ids.add(id);
}
for (const a of new Set([...html.matchAll(/href="#([^"]+)"/g)].map((x) => x[1]))) if (a && !ids.has(a)) errs.push(`E3 anchor targets missing id: #${a}`);

/* E4 / E5 figures */
const imgs = new Set();
for (const src of [...html.matchAll(/<img[^>]+src="([^"]+)"/g)].map((x) => x[1])) {
  if (/^(https?:|data:)/.test(src)) continue;
  imgs.add(path.basename(src));
  if (!fs.existsSync(path.resolve(root, src))) errs.push(`E4 missing image: ${src}`);
}
const figDir = path.join(root, "figs");
if (fs.existsSync(figDir)) for (const f of fs.readdirSync(figDir)) {
  if (!imgs.has(f)) warns.push(`E5 figs/${f} is not referenced by any <img>`);
}

/* E6 equation numbers */
const eqs = [...html.matchAll(/<span class="eqno">\s*\((\d+)\)\s*<\/span>/g)].map((x) => +x[1]);
const dup = eqs.filter((n, i) => eqs.indexOf(n) !== i);
if (dup.length) errs.push(`E6 duplicate equation number(s): ${[...new Set(dup)].join(", ")}`);
for (let i = 1; i < eqs.length; i++) if (eqs[i] !== eqs[i - 1] + 1) warns.push(`E6 equation numbers jump: (${eqs[i - 1]}) → (${eqs[i]})`);

/* E7 forbidden */
const scan = html.replace(/<pre\b[\s\S]*?<\/pre>/g, "");
if (scan.includes("scrollIntoView")) errs.push("E7 scrollIntoView found; move nav.scrollTop instead");
if (/class="frac"/.test(scan)) errs.push('E7 class="frac" is dead; write LaTeX in .tex');
for (const [ch, name] of [["\u2016", "U+2016 ‖"], ["\u2225", "U+2225 ∥"]]) if (scan.includes(ch)) errs.push(`E7 ${name} has no glyph in CJK fonts`);
if (/border-left:\s*3px solid/.test(scan)) warns.push("E7 leftover border-left 3px (old side-bar aside)");

/* E8 figure caption provenance */
for (const m of html.matchAll(/<figcaption\b[\s\S]*?<\/figcaption>/g)) {
  if (!SRC_LABEL.test(m[0])) warns.push("E8 figcaption without a source label (Fig./Table/本文推算/本页绘制)");
}

/* E9 table caption */
for (const m of html.matchAll(/<table\b/g)) {
  if (!html.slice(Math.max(0, m.index - 400), m.index + 3200).includes("tbl-cap")) errs.push(`E9 table without .tbl-cap @${m.index}`);
}

/* E10 xrefs */
const heads = new Set([...html.matchAll(/<h[23][^>]*><span class="sn">(\d+(?:\.\d+)?)<\/span>/g)].map((x) => x[1]));
for (const ref of new Set([...html.matchAll(/(?:see|见)\s*<b>?(\d+(?:\.\d+)?)\s*(?:节|章)/g)].map((x) => x[1]))) {
  if (!heads.has(ref)) warns.push(`E10 cross-reference to missing section: ${ref}`);
}

/* E11 portability */
for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
  const u = m[1];
  if (/^(#|mailto:|data:)/.test(u)) continue;
  if (/^(\/Users\/|\/home\/|\/var\/|\/opt\/|[A-Za-z]:\\\\|file:\/\/)/.test(u)) errs.push(`E11 absolute path: ${u}`);
  else if (/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u)) errs.push(`E11 localhost URL: ${u}`);
  else if (/^https?:\/\//.test(u) && /<(link|script|img)[^>]*$/.test(html.slice(Math.max(0, m.index - 200), m.index))) warns.push(`E11 remote resource: ${u}`);
}

/* W1 CJK spacing */
const miss = html.match(/[\u4e00-\u9fff][A-Za-z0-9]/g) || [];
if (miss.length > 8) warns.push(`W1 ~${miss.length} places missing a space between CJK and Latin`);

const kb = Math.round(Buffer.byteLength(html) / 1024);
console.log(`\n${"=".repeat(58)}\n${page}`);
console.log(`  h2=${(html.match(/<h2/g) || []).length}  h3=${(html.match(/<h3/g) || []).length}  table=${(html.match(/<table/g) || []).length}  eq=${eqs.length}  img=${imgs.size}  KB=${kb}`);
console.log("=".repeat(58));
if (errs.length) { console.log(`\n✗ ERROR (${errs.length})`); errs.slice(0, 30).forEach((e) => console.log("  " + e)); }
if (warns.length) { console.log(`\n! WARN (${warns.length})`); warns.slice(0, 20).forEach((w) => console.log("  " + w)); }
const ok = !errs.length && (!strict || !warns.length);
console.log("\n" + (ok ? "✓ PASS" : "✗ FAIL") + "\n");
process.exit(ok ? 0 : 1);
