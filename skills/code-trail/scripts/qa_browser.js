// Browser gate. Evaluate this in the page (paste, or a CDP tool) and read the JSON.
// Every key must be true. Wait for async completion: it returns a Promise.
(async () => {
  const out = {};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const h2 = document.querySelector("h2");
  out.cssLoaded = !!h2 && parseFloat(getComputedStyle(h2).fontWeight) >= 600
    && getComputedStyle(document.body).margin === "0px";

  const vw = window.innerWidth;
  const spill = [...document.querySelectorAll("body *")].filter((n) => {
    const r = n.getBoundingClientRect();
    return r.width > 0 && r.right > vw + 1
      && !n.closest("pre") && !n.closest("svg") && !n.closest(".tw")
      && !n.closest(".codebody") && getComputedStyle(n).position !== "fixed";
  }).map((n) => n.className || n.tagName);
  out.noOverflowX = document.documentElement.scrollWidth <= vw + 1 && spill.length === 0;
  if (spill.length) out.spill = spill.slice(0, 5);

  out.figsLoaded = [...document.images].every((i) => i.complete && i.naturalWidth > 0);

  const target = Math.max(0, Math.min(document.documentElement.scrollHeight - window.innerHeight, 600));
  const beh = document.documentElement.style.scrollBehavior;
  document.documentElement.style.scrollBehavior = "auto";
  window.scrollTo(0, target);
  await sleep(420);
  out.scrollStable = Math.abs(window.scrollY - target) <= 2;
  window.scrollTo(0, 0);
  document.documentElement.style.scrollBehavior = beh;

  const toc = document.querySelector("nav.toc");
  out.tocActive = !toc || !toc.querySelector("a") || !!toc.querySelector("a.on");

  const codes = [...document.querySelectorAll("pre code[data-lang]")];
  out.highlighted = codes.length > 0
    && document.documentElement.dataset.highlighted === "1"
    && codes.every((c) => c.classList.contains("hljs"));

  out.gutters = [...document.querySelectorAll(".codefile")].every((cf) => {
    const code = cf.querySelector("pre code");
    const ln = cf.querySelectorAll(".ln span").length;
    if (!code || !ln) return true;
    const want = code.textContent.replace(/\n$/, "").split("\n").length;
    return ln === want;
  });

  out.copies = [...document.querySelectorAll(".codefile")].every((cf) => {
    const fn = cf.querySelector(".fn");
    return !fn || !!fn.querySelector(".copy");
  });

  return out;
})()
