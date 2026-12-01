/* code-trail · highlight boot: highlight.js core + the languages a code walkthrough needs.
   Built by `bun run build` into runtime/highlight.min.js (committed, no runtime deps). */
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import go from "highlight.js/lib/languages/go";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import kotlin from "highlight.js/lib/languages/kotlin";
import latex from "highlight.js/lib/languages/latex";
import makefile from "highlight.js/lib/languages/makefile";
import markdown from "highlight.js/lib/languages/markdown";
import plaintext from "highlight.js/lib/languages/plaintext";
import protobuf from "highlight.js/lib/languages/protobuf";
import python from "highlight.js/lib/languages/python";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

const LANGS = { bash, c, cpp, csharp, diff, dockerfile, go, ini, java, javascript, json,
  kotlin, latex, makefile, markdown, plaintext, protobuf, python, ruby, rust, sql,
  typescript, xml, yaml };

for (const [name, lang] of Object.entries(LANGS)) hljs.registerLanguage(name, lang);
hljs.configure({ ignoreUnescapedHTML: true });
window.hljs = hljs;

function paint() {
  document.querySelectorAll("pre code[data-lang]").forEach((el) => {
    const lang = el.dataset.lang.trim().toLowerCase();
    if (lang === "text" || !hljs.getLanguage(lang)) { el.classList.add("hljs"); return; }
    el.className = `hljs language-${lang}`;
    try { hljs.highlightElement(el); } catch (err) { /* a fragment is not a program */ }
  });
  document.documentElement.dataset.highlighted = "1";
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", paint);
else paint();
