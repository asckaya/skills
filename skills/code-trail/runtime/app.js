/* code-trail runtime: progress, toc, line numbers, copy, two widgets.
   No dependencies. Runs after highlight.min.js (both are deferred). */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (tag, cls, html) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  };

  /* ---------- reading progress ---------- */
  const prog = $("#prog");
  const totop = $("#totop");
  let queued = false;
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (prog) prog.style.width = max > 0 ? `${Math.min(100, (window.scrollY / max) * 100)}%` : "0";
      if (totop) totop.classList.toggle("on", window.scrollY > 600);
    });
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  onScroll();
  if (totop) totop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));

  /* ---------- toc highlight ---------- */
  const toc = $("nav.toc");
  const heads = $$("main h2[id]");
  if (toc && heads.length) {
    const links = new Map($$("a", toc).map((a) => [a.getAttribute("href").slice(1), a]));
    const pick = () => {
      let current = heads[0].id;
      for (const h of heads) if (h.getBoundingClientRect().top < window.innerHeight * 0.3) current = h.id;
      links.forEach((a, id) => a.classList.toggle("on", id === current));
      const on = links.get(current);
      if (on) {
        const box = toc.getBoundingClientRect();
        const r = on.getBoundingClientRect();
        if (r.top < box.top + 40) toc.scrollTop += r.top - box.top - 32;
        else if (r.bottom > box.bottom - 32) toc.scrollTop += r.bottom - box.bottom + 32;
      }
    };
    let t = false;
    window.addEventListener("scroll", () => {
      if (t) return;
      t = true;
      requestAnimationFrame(() => { t = false; pick(); });
    }, { passive: true });
    pick();
  }

  /* ---------- line numbers + copy ---------- */
  const refOf = (cf) => {
    const src = cf.dataset.src;
    const path = cf.querySelector(".fn .path");
    const raw = (src || (path && path.textContent) || "").trim();
    const m = raw.match(/:(\d+)(?:-(\d+))?\s*$/);
    return { raw, start: m ? +m[1] : 0 };
  };

  $$(".codefile").forEach((cf) => {
    const code = cf.querySelector("pre code");
    if (!code) return;
    const body = cf.querySelector(".codebody");
    const { raw, start } = refOf(cf);
    const total = code.textContent.replace(/\n$/, "").split("\n").length;

    if (body && start && total) {
      const gutter = el("div", "ln");
      for (let i = 0; i < total; i++) {
        const n = start + i;
        // refs like `:120-148` are a window; print absolute numbers, dim the last line if short
        gutter.appendChild(el("span", "", String(n)));
      }
      body.insertBefore(gutter, body.firstChild);
      body.classList.add("has-ln");
    }

    const head = cf.querySelector(".fn");
    if (head && !head.querySelector(".copy")) {
      const zh = (document.documentElement.lang || "").toLowerCase().startsWith("zh");
      const btn = el("button", "copy", zh ? "复制" : "Copy");
      btn.type = "button";
      btn.setAttribute("aria-label", `${zh ? "复制" : "Copy"} ${raw || "code"}`);
      btn.addEventListener("click", async () => {
        const text = code.textContent.replace(/\n$/, "");
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          const ta = el("textarea");
          ta.value = text;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
        }
        btn.textContent = zh ? "已复制" : "Copied";
        btn.classList.add("ok");
        setTimeout(() => { btn.textContent = zh ? "复制" : "Copy"; btn.classList.remove("ok"); }, 1200);
      });
      head.appendChild(btn);
    }
  });

  /* ---------- <cd-pipeline>: one stage at a time ---------- */
  class Pipeline extends HTMLElement {
    connectedCallback() {
      if (this._built) return;
      this._built = true;
      const stages = $$("cd-stage", this);
      if (!stages.length) return;
      const titles = stages.map((s, i) => s.dataset.name || s.getAttribute("title") || `步骤 ${i + 1}`);
      const bar = el("div", "cd-bar");
      const body = el("div", "cd-body");
      stages.forEach((s, i) => {
        const b = el("button", "cd-tab" + (i === 0 ? " on" : ""), titles[i]);
        b.type = "button";
        b.addEventListener("click", () => {
          $$("button", bar).forEach((x) => x.classList.toggle("on", x === b));
          [...body.children].forEach((p, j) => p.classList.toggle("on", j === i));
        });
        bar.appendChild(b);
      });
      stages.forEach((s, i) => {
        const p = el("div", "cd-panel" + (i === 0 ? " on" : ""));
        p.innerHTML = s.innerHTML;
        body.appendChild(p);
      });
      this.innerHTML = "";
      this.append(bar, body);
    }
  }

  /* ---------- <cd-steps>: sequence + detail panel ---------- */
  class Steps extends HTMLElement {
    connectedCallback() {
      if (this._built) return;
      this._built = true;
      const steps = $$("cd-step", this);
      if (!steps.length) return;
      const nav = el("ol", "cd-steps-nav");
      const body = el("div", "cd-steps-body");
      const go = (i) => {
        $$("button", nav).forEach((b, j) => b.classList.toggle("on", j === i));
        [...body.children].forEach((p, j) => p.classList.toggle("on", j === i));
      };
      steps.forEach((s, i) => {
        const li = el("li");
        const b = el("button", i === 0 ? "on" : "", `<span class="n">${i + 1}</span>${s.getAttribute("title") || ""}`);
        b.type = "button";
        b.addEventListener("click", () => go(i));
        li.appendChild(b);
        nav.appendChild(li);
        const p = el("div", "cd-step" + (i === 0 ? " on" : ""));
        if (s.dataset.src) p.appendChild(el("div", "cd-src", s.dataset.src));
        const inner = el("div");
        inner.innerHTML = s.innerHTML;
        p.appendChild(inner);
        body.appendChild(p);
      });
      this.innerHTML = "";
      this.append(nav, body);
      this.addEventListener("keydown", (e) => {
        const cur = $$("button", nav).findIndex((b) => b.classList.contains("on"));
        if (e.key === "ArrowDown" || e.key === "ArrowRight") { e.preventDefault(); go((cur + 1) % steps.length); }
        if (e.key === "ArrowUp" || e.key === "ArrowLeft") { e.preventDefault(); go((cur - 1 + steps.length) % steps.length); }
      });
    }
  }

  customElements.define("cd-pipeline", Pipeline);
  customElements.define("cd-steps", Steps);
})();
