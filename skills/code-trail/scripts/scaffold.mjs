// New page folder + runtime copies. usage: <js> scripts/scaffold.mjs <slug> "<title>"
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { js, skillDir } from "./lib.mjs";

const [slug, title = slug] = process.argv.slice(2);
if (!slug) {
  console.error('usage: <js> scripts/scaffold.mjs <slug> "<title>"');
  process.exit(2);
}

const out = process.env.CODE_TRAIL_OUT || join(process.cwd(), "html");
const dir = join(out, slug);
if (existsSync(dir)) {
  console.error(`already exists: ${relative(process.cwd(), dir)}`);
  process.exit(1);
}
mkdirSync(dir, { recursive: true });

writeFileSync(join(dir, "index.html"), `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="stylesheet" href="../assets/style.css">
</head>
<body>
<div id="prog"></div>

<main>
<header class="top">
  <div class="kicker">repo @ commit</div>
  <h1>${title}<span class="sub">which path this page follows</span></h1>
  <div class="meta"><b>scope</b> … lines</div>
  <p class="lede">What this page answers.</p>
</header>

<h2 id="s0"><span class="sn">0</span>Start<span class="pg">path.py:1-20</span></h2>
<p>…</p>

<div class="codefile" data-src="path/to/file.py:1-8">
  <div class="fn"><span class="path">path/to/file.py:1-8</span><span class="tag">source</span></div>
  <div class="codebody"><pre><code data-lang="python">def main():
    ...
</code></pre></div>
</div>
<div class="ann"><span class="ttl">Reading</span><p>Why this block matters.</p></div>

<footer><p>repo @ commit. Line anchors follow that commit.</p></footer>
</main>

<script defer src="../assets/highlight.min.js"></script>
<script defer src="../assets/app.js"></script>
</body>
</html>
`);

writeFileSync(join(dir, "README.md"), `# ${slug}

- repo \`…\` @ \`…\`
- page \`index.html\` (assets/ moves with it)
- check \`${js()} ${relative(process.cwd(), join(skillDir, "scripts/qa_static.mjs"))} ${relative(process.cwd(), join(dir, "index.html"))} --repo <clone>\`

| file | lines | why |
| --- | --- | --- |
`);
if (!existsSync(join(out, "assets", "style.css"))) console.log("assets missing: run scripts/build.mjs first");
console.log(`created ${relative(process.cwd(), dir) || dir}`);
