// The encyclopedia of Karchi's machines at /stroje, open to everyone: one article per machine in plain prose, its
// specifications as a fetch where Wikipedia has the picture. The texts live in src/wiki/*.json: clanky (articles, written by
// Astra from checked facts), boxy (the box on the right) and zdroje (the sources behind {kód} in a text).
// In a text [[asus]] or [[asus|asusu]] links another article, {disk} cites a source and **x** is bold.
// This repo and these pages are public: no serial numbers, prices, addresses or names of other people.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import BOXY from "./wiki/boxy.json" with { type: "json" };
import CLANKY from "./wiki/clanky.json" with { type: "json" };
import ZDROJE from "./wiki/zdroje.json" with { type: "json" };

type Clanok = { nazov: string; uvod: string[]; casti: { nadpis: string; odseky: string[] }[] };
type Box = { farba: string; znak: string; naco: string; od: string; fetch: string[][]; tab: string[][] };
const clanky: Record<string, Clanok> = CLANKY.clanky;
const boxy: Record<string, Box> = BOXY;
const zdroje: Record<string, string> = ZDROJE;
export const IDS = Object.keys(boxy);

const CSS_V = createHash("sha256").update(readFileSync(new URL("../static/wiki.css", import.meta.url))).digest("hex").slice(0, 10);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const slug = (s: string) => plain(s).replace(/[^a-z0-9]+/g, "-");
const clanok = (id: string) => {
  const c = clanky[id], b = boxy[id];
  if (!c || !b) throw new Error(`wiki: článok ${id} chýba`);
  return { ...c, ...b };
};

/** The markup of a text; `refs` collects the cited sources in the order of their numbers. */
function text(s: string, refs: string[], self = "") {
  return esc(s)
    .replace(/(\b\d{1,3}\.?) (?=\S)/g, "$1\u00a0") // a number stays with its unit, a day with its month
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/\[\[(\w+)(?:\|(.+?))?\]\]/g, (_, id: string, t?: string) => {
      if (!clanky[id]) throw new Error(`wiki: odkaz na neznámy článok ${id}`);
      return id === self ? (t ?? id) : `<a href="/stroje/${id}">${t ?? id}</a>`;
    })
    .replace(/\{(\w+)\}/g, (_, k: string) => {
      if (!zdroje[k]) throw new Error(`wiki: neznámy zdroj ${k}`);
      if (!refs.includes(k)) refs.push(k);
      const n = refs.indexOf(k) + 1;
      return `\u2060<sup><a href="#zdroj-${n}" aria-label="Zdroj ${n}">[${n}]</a></sup>`;
    });
}

// Search as on Wikipedia: it suggests articles while he types, Enter opens the chosen one.
const INDEX = JSON.stringify(IDS.map((id) => {
  const c = clanok(id);
  const words = [id, c.nazov, c.naco, ...c.uvod, ...c.casti.flatMap((x) => x.odseky)].join(" ").replace(/[{[*\]}|]/g, " ");
  return { id, nazov: c.nazov, naco: c.naco, w: plain(words) };
})).replace(/</g, "\\u003c");
const SEARCH = `const A=${INDEX},q=document.getElementById("q"),s=document.getElementById("sug");let n=0,hit=[];
const plain=t=>t.toLowerCase().normalize("NFD").replace(/[\\u0300-\\u036f]/g,"");
function show(){const w=plain(q.value).trim();hit=w?A.filter(a=>a.w.includes(w)):[];s.replaceChildren(...(hit.length||!w?hit:[null]).map((a,i)=>{const li=document.createElement("li"),l=document.createElement(a?"a":"p");
if(a){l.href="/stroje/"+a.id;const d=document.createElement("span");d.textContent=a.naco;l.append(a.nazov,d);if(i===n)li.className="on"}else l.textContent="Žiadny článok";li.append(l);return li}))}
q.addEventListener("input",()=>{n=0;show()});
q.addEventListener("keydown",e=>{if((e.key==="ArrowDown"||e.key==="ArrowUp")&&hit.length){e.preventDefault();n=(n+(e.key==="ArrowDown"?1:hit.length-1))%hit.length;show()}if(e.key==="Escape"){q.value="";show()}});
document.getElementById("f").addEventListener("submit",e=>{e.preventDefault();if(hit[n])location.href="/stroje/"+hit[n].id});
document.addEventListener("keydown",e=>{if(e.ctrlKey&&e.key.toLowerCase()==="k"){e.preventDefault();q.focus()}});`;

const page = (title: string, about: string, toc: string, art: string) => `<!doctype html>
<html lang="sk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(about)}">
<link rel="stylesheet" href="/static/wiki.css?v=${CSS_V}">
<link rel="icon" href="/static/icon.svg" type="image/svg+xml">
</head>
<body>
<header class="head">
  <a href="/stroje">Wikipédia strojov</a>
  <form id="f" role="search"><input id="q" type="search" autocomplete="off" aria-label="Hľadať vo Wikipédii strojov" placeholder="Hľadať článok"><ul class="sug" id="sug"></ul></form>
  <a class="in" href="/stroje/zive">Prihlásiť sa</a>
</header>
<div class="body">
<nav class="toc" aria-label="Obsah">${toc}</nav>
<main class="art">
${art}
</main>
</div>
<script>${SEARCH}</script>
</body>
</html>`;

function box(id: string) {
  const c = clanok(id);
  const picture = `<svg viewBox="0 0 33 22" role="img" aria-label="Kresba notebooku"><g fill="${c.farba}"><path d="M5 1h23v1H5zM5 15h23v1H5zM4 2h1v13H4zM28 2h1v13h-1zM2 17h29v1H2zM1 18h1v2H1zM31 18h1v2h-1zM2 20h29v1H2z"/><path d="${c.znak}"/></g></svg>`;
  const rows = c.tab.map(([k = "", v]) => (v === undefined ? `<tr><th class="h" colspan="2">${esc(k)}</th></tr>` : `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`)).join("");
  return `<aside class="box" aria-label="Špecifikácie"><b>${esc(c.nazov)}</b><div class="fetch" style="--c:${c.farba}">${picture}<div class="t">karchi@${id}</div><dl>${c.fetch.map(([k = "", v = ""]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></div><p class="cap">Špecifikácie stroja ${id}, 30. 12. 2026</p><table>${rows}</table></aside>`;
}

function article(id: string) {
  const c = clanok(id), refs: string[] = [];
  const p = (l: string[]) => l.map((o) => `<p>${text(o, refs, id)}</p>`).join("\n");
  const body = `${p(c.uvod)}\n${c.casti.map((x) => `<h2 id="${slug(x.nadpis)}">${esc(x.nadpis)}</h2>\n${p(x.odseky)}`).join("\n")}`;
  const others = IDS.map((i) => (i === id ? `<strong>${esc(c.nazov)}</strong>` : `<a href="/stroje/${i}">${esc(clanok(i).nazov)}</a>`)).join(" · ");
  return page(
    `${c.nazov} – Wikipédia strojov`,
    `${c.nazov}: ${c.naco}.`,
    `<p>Obsah</p><ul>${["Úvod", ...c.casti.map((x) => x.nadpis), "Zdroje"].map((n) => `<li><a href="#${slug(n)}">${esc(n)}</a></li>`).join("")}</ul>`,
    `<h1 id="uvod">${esc(c.nazov)}</h1><p class="from">Z Wikipédie strojov</p>${box(id)}${body}
<h2 id="zdroje">Zdroje</h2><ol class="refs">${refs.map((k, n) => `<li id="zdroj-${n + 1}">${esc(zdroje[k] ?? "")}</li>`).join("")}</ol>
<div class="navbox"><b>Karchiho stroje</b><p>${others}</p></div>`,
  );
}

function main() {
  const rows = IDS.map((id) => {
    const c = clanok(id);
    return `<tr><td><a href="/stroje/${id}">${esc(c.nazov)}</a></td><td>${esc(c.naco)}</td><td>${esc(c.od)}</td></tr>`;
  });
  return page(
    "Wikipédia strojov – Karchi",
    "Karchiho počítače: odkiaľ sú, čo majú za sebou a čo dokážu.",
    `<p>Články</p><ul>${IDS.map((id) => `<li><a href="/stroje/${id}">${esc(clanok(id).nazov)}</a></li>`).join("")}</ul>`,
    `<h1 id="uvod">Hlavná stránka</h1><p class="from">Päť strojov, päť článkov. <a href="/">Karchi</a></p>${CLANKY.hlavna.map((o) => `<p>${text(o.replace(/\{\w+\}/g, ""), [])}</p>`).join("\n")}
<h2>Stroje</h2><table class="list"><tr><th>Stroj</th><th>Na čo je</th><th>U Karchiho</th></tr>${rows.join("")}</table>`,
  );
}

/** Every public page by its path, rendered once at the start. */
export const wiki = new Map<string, Buffer>([["/stroje", Buffer.from(main())], ...IDS.map((id) => [`/stroje/${id}`, Buffer.from(article(id))] as const)]);
