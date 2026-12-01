---
name: code-trail
description: Turn a repository or a diff into a single-page HTML code walkthrough — fetch the source at a pinned commit, trace one path through it, quote code with path:line anchors, and ship one self-contained file. Use when the user gives a repo URL or a local checkout and asks to "walk me through this code", "read this codebase with me", "make a source walkthrough page", or asks to revise an existing page under html/.
---

# code-trail

A repository in, one HTML page out. Page language follows the user; this document, script output and comments are English. `<js>` below means the runtime you already use — `bun` or `node`.

## Files

| Path | Role |
| --- | --- |
| `runtime/style.css` | the only style source; no build step |
| `runtime/app.js` | line numbers, copy, progress, TOC, `<cd-pipeline>` / `<cd-steps>` |
| `runtime/highlight.min.js` | highlight.js bundle, ~90 KB, 24 languages |
| `scripts/build.mjs` | installs the three runtime files into `<out>/assets/`, seeds `style-guide.html` once |
| `scripts/scaffold.mjs` | new page folder under `<out>/` |
| `scripts/qa_static.mjs` | structure + anchor gate (`--repo` checks the quoted lines) |
| `scripts/qa_browser.js` | layout gate, paste into the page |
| `scripts/bundle.mjs` | optional single-file export |

Assets are shared, one copy per site, exactly like the paper pipeline:

```
html/
  assets/{style.css,app.js,highlight.min.js}
  style-guide.html        seeded once, then yours
  <slug>/index.html       links ../assets/...
  <slug>/dist/            single-file export
```

Highlight before app — both classic scripts, so `file://` works.

## What the page is

One path through a running system, stopped at the places where the design decides something.

- Not an API reference, not a directory tour. Breadth goes in tables, depth in the two or three places that are surprising.
- Every structural claim carries `path/file.py:120-148`; every number is read from the source or marked as derived here.
- Quoted code is verbatim at the pinned commit. Your reading goes in `.ann` or prose, never inside the quote.
- Tests and config defaults are sources too; they often explain the loop better than the loop.

A good path has a question attached, crosses three or more files, and includes one thing that would surprise a competent engineer.

## Shape is yours

`main` is a centered 864px column. `.wrap` + `nav.toc` adds a 206px sidebar (TOC needs `id="s0"`, `#s1`, …); it collapses below 920px. Use it for long pages, skip it otherwise.

Components, when the path needs them: `header.top` (`.kicker`, `h1 .sub`, `.meta`, `.lede`), `h2 .sn .pg`, `.kpis`, `.tw` + `.tbl-cap`, `.codefile`, `.ann`, `.note` / `.det` / `.warn` / `.crit`, `.takeaway`, `ol.steps`, `figure` + inline SVG, `<cd-pipeline>`, `<cd-steps>`.

Spines that work, as examples only: entry trace (command → config → loop → subsystem), subsystem map (layers → interface table → one dive each), change walk (diff → reason → old vs new).

## Anchors

```bash
git clone --depth 1 <url> /tmp/<name>      # --branch <tag> if the user named a version
git -C /tmp/<name> rev-parse --short HEAD  # put this in the header and README
```

Line numbers are meaningless without the commit. If the clone is already there, pull instead of re-cloning.

```bash
<js> scripts/build.mjs                       # CODE_TRAIL_OUT overrides ./html
<js> scripts/scaffold.mjs <slug> "<title>"
```

`build.mjs` is idempotent: it refreshes `assets/` and never overwrites an existing style guide.

Then write the sections in the order the code runs. Replace the scaffold entirely; it is a shell, not an outline.

## Code blocks

```html
<div class="codefile" data-src="src/mjlab/sim/sim.py:504-520">
  <div class="fn"><span class="path">src/mjlab/sim/sim.py:504-520</span><span class="tag">source</span></div>
  <div class="codebody"><pre><code data-lang="python">def step(self):
    ...
</code></pre></div>
</div>
```

- Plain text only. No `<span>` inside `<code>` — the runtime highlights from `data-lang`, and hand-written spans go stale.
- One block, one point, under ~48 lines. Quote the half that decides; name the rest in prose.
- `data-src` is `path:start-end`, relative, no absolute paths. The gutter numbers `start…start+n` by itself.
- Inline `⟵` only when the line needs pointing at, and then `data-annotated` on the `.codefile`. Otherwise use `.ann`.
- Languages: bash, c, cpp, csharp, diff, dockerfile, go, ini, java, javascript, json, kotlin, latex, makefile, markdown, plaintext, protobuf, python, ruby, rust, sql, typescript, xml, yaml. Anything else renders plain — to add one, edit `src/highlight.entry.js` and rerun `build-highlight.mjs`.

## Gates

```bash
<js> scripts/qa_static.mjs html/<slug>/index.html --repo /tmp/<name> --strict
<js> scripts/serve.mjs html 8765          # then evaluate scripts/qa_browser.js in the page
```

`--repo` turns the page into a claim about real code: the file must exist, the range must fit, every quoted line must still be in it. Without it only structure is checked. The browser gate returns `cssLoaded`, `noOverflowX`, `figsLoaded`, `scrollStable`, `tocActive`, `highlighted`, `gutters`, `copies` — all true.

```bash
<js> scripts/bundle.mjs html/<slug>/index.html -o html/<slug>/dist/<slug>.html
```

Inlines css and scripts, leaves `<pre>` masked. Open the result over `file://` and confirm it reads with no network.

## Vendor and runtime

`bun install` once (pnpm / yarn / npm work too — nothing sniffs for a package manager). Build the highlighter with `<js> scripts/build-highlight.mjs`; the bundle is committed, so a page never needs `node_modules`.

Everything is built-in-module ESM: no bash, no `.ps1` twin, no Python. Scripts re-enter themselves through `process.execPath`, so running under bun stays under bun.

## Traps

| Symptom | Cause |
| --- | --- |
| gutter off by N | `data-src` and the quoted text disagree |
| "quoted line not found" | upstream moved; fix the quote and the range, not the check |
| spans inside code in the source | hand-edited highlight output |
| page unstyled from disk | `type="module"`, or `build.mjs` never ran |
| TOC dead | headings missing `id`, or no `nav.toc` |
| 40 lines of boilerplate | you quoted the file instead of the decision |

## Checklist

- [ ] repo and commit in header and `README.md`
- [ ] `qa_static.mjs --repo <clone> --strict` passes
- [ ] browser gate: eight keys true
- [ ] every code block has `data-src` and a known language
- [ ] every table has a caption; derived numbers say so
- [ ] page reads top to bottom without the sidebar
- [ ] index row added; `dist/` and scratch clones not committed
