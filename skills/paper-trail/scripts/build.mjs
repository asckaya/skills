// Build every generated asset. Output root: $PAPER_HTML (default: <cwd>/html)
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, existsSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const skill = resolve(here, '..');
const out = resolve(process.env.PAPER_HTML || join(process.cwd(), 'html'));
const assets = join(out, 'assets');

if (!existsSync(join(skill, 'node_modules'))) {
  console.error('devDeps missing — run `bun install` (or pnpm / yarn / npm) in this skill folder');
  process.exit(1);
}
mkdirSync(join(assets, 'vendor/katex/fonts'), { recursive: true });

// Resolve package CLIs to their JS entry points: works on every OS, no .cmd twin.
const cli = (pkg, rel) => join(skill, 'node_modules', pkg, rel);
// The stylesheet lives in this skill but styles a project elsewhere: compile through a
// generated entry that imports it and adds the project's pages as content sources.
// Without this, Tailwind only sees the skill's own files and emits no utility classes
// for the pages (the old relative @source broke when the skill moved out of html/).
const entry = join(skill, '.build-entry.css');
const run = (cmd, args) => { console.log('>', cmd, args.join(' ')); execFileSync(cmd, args, { stdio: 'inherit' }); };

// 1) Tailwind -> assets/style.css
writeFileSync(entry, `@import "./src/style.css";\n@source "${relative(skill, out)}/**/*.html";\n`);
run(process.execPath, [cli('@tailwindcss/cli', 'dist/index.mjs'), '-i', entry, '-o', join(assets, 'style.css'), '--minify']);
rmSync(entry, { force: true });

// 2) three.js demo -> assets/vendor/traj3d.js
run(process.execPath, [cli('esbuild', 'bin/esbuild'), join(skill, 'src/traj3d.js'), '--bundle',
  '--minify', '--format=iife', '--target=es2020', `--outfile=${join(assets, 'vendor/traj3d.js')}`]);

// 3) KaTeX runtime + fonts
const dist = join(skill, 'node_modules/katex/dist');
cpSync(join(dist, 'katex.min.js'), join(assets, 'vendor/katex/katex.min.js'));
cpSync(join(dist, 'katex.min.css'), join(assets, 'vendor/katex/katex.min.css'));
cpSync(join(dist, 'fonts'), join(assets, 'vendor/katex/fonts'), { recursive: true });

// 4) runtime scripts that ship with the pages
for (const f of ['app.js', 'widgets.js', 'math.js']) {
  const src = join(skill, 'runtime', f);
  if (existsSync(src)) cpSync(src, join(assets, f));
}

// 5) style guide: seed it once, never overwrite a hand-edited copy
//    (it is a living document — the project owns it after the first build)
const guide = join(out, 'style-guide.html');
if (!existsSync(guide)) {
  cpSync(join(skill, 'src/style-guide.html'), guide);
  console.log('> seeded', guide);
}

console.log('done ->', assets);
