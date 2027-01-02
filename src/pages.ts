// Server-rendered HTML of dvoriste.xyz. The shared tokens and one stylesheet, one pixel font, no client code on the home page.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Repo } from "./repos.ts";
import { SITES, type Uptime } from "./sites.ts";

// Cloudflare caches /static for a day, so each stylesheet link carries a hash of its content.
const version = (file: string) => createHash("sha256").update(readFileSync(new URL(`../static/${file}`, import.meta.url))).digest("hex").slice(0, 10);
const TOKENS_V = version("karchi-tokens.css");
const CSS_V = version("style.css");

export type Measured = { up: Uptime[]; first: Map<string, number>; from: number };

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
const clock = (ts: number) =>
  new Date(ts * 1000).toLocaleTimeString("sk-SK", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bratislava" });
export const pct = (x: number | null) => (x === null ? "–" : x >= 0.9995 ? "100 %" : `${(Math.floor(x * 1000) / 10).toLocaleString("sk-SK")} %`);

// Karchi's public profiles, in the order of the links under his name.
const PROFILES = [
  { net: "GitHub", handle: "Gooder24", url: "https://github.com/Gooder24", cls: "gh" },
  { net: "Instagram", handle: "karel_v_oblacich", url: "https://www.instagram.com/karel_v_oblacich/", cls: "ig" },
  { net: "Facebook", handle: "Karol Ľupták", url: "https://www.facebook.com/profile.php?id=100044671686251", cls: "fb" },
  { net: "X", handle: "Gooder24", url: "https://x.com/Gooder24", cls: "x" },
  { net: "Discord", handle: "karchi24", url: "https://discord.com/users/809861629344350268", cls: "dc" },
  // Discord opens a profile only by its number, and this account's number is not known: the name is shown as text.
  { net: "Discord", handle: "gooder24", url: "", cls: "dc" },
];

// Colour of each language, from the KarchiOS palette (static/style.css .l-*).
const LANG: Record<string, string> = { TypeScript: "ts", Go: "go", Python: "py", Shell: "sh", Rust: "rs" };

// Calendar days in Bratislava between the push and today: "dnes" is today's date, not the last 24 hours.
const day = (t: number) => Date.parse(new Date(t).toLocaleDateString("sv-SE", { timeZone: "Europe/Bratislava" }));
function ago(iso: string) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const days = Math.round((day(Date.now()) - day(t)) / 86_400_000);
  if (days < 1) return "dnes";
  if (days < 2) return "včera";
  if (days < 14) return `pred ${days} dňami`;
  if (days < 60) return `pred ${Math.floor(days / 7)} týždňami`;
  return `pred ${Math.floor(days / 30)} mesiacmi`;
}

// A 5×5 pixel mark per project, mirrored like a sprite and drawn from a hash of its name, in its language colour.
function mark(name: string) {
  const h = createHash("sha256").update(name).digest();
  const px: string[] = [];
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 3; x++)
      if (((h[y] ?? 0) >> x) & 1) for (const cx of new Set([x, 4 - x])) px.push(`<rect x="${cx}" y="${y}" width="1" height="1"/>`);
  return `<svg class="mark" viewBox="0 0 5 5" aria-hidden="true">${px.join("")}</svg>`;
}

function cards(repos: Repo[]) {
  return repos
    .map((r) => {
      const meta = [
        r.lang ? `<span class="lang"><i aria-hidden="true"></i>${esc(r.lang)}</span>` : "",
        ago(r.pushed) ? `<span>upravené ${ago(r.pushed)}</span>` : "",
        r.stars ? `<span>${r.stars} ${r.stars === 1 ? "hviezdička" : r.stars < 5 ? "hviezdičky" : "hviezdičiek"}</span>` : "",
        r.site ? `<a href="${esc(r.site)}">${esc(r.site.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</a>` : "",
      ].filter(Boolean);
      return `      <li class="card l-${LANG[r.lang ?? ""] ?? "x"}">
        <div class="head">${mark(r.name)}<a class="name" href="https://github.com/Gooder24/${esc(r.name)}">${esc(r.name)}</a></div>
        <p>${esc(r.about)}</p>
        <div class="meta">${meta.join("")}</div>
      </li>`;
    })
    .join("\n");
}

function bars(u: Uptime) {
  return u.days
    .map((d) => {
      const cls = d === null ? "none" : d >= 0.999 ? "ok" : d >= 0.95 ? "some" : "bad";
      return `<i class="${cls}"></i>`;
    })
    .join("");
}

export function siteRows({ up }: Measured, open: boolean) {
  return SITES.filter((s) => s.open === open)
    .map((s) => {
      const u = up.find((x) => x.id === s.id)!;
      const state = u.up === null ? "none" : u.up ? "ok" : "bad";
      const label = u.up === null ? "nemerané" : u.up ? "beží" : "nedostupná";
      return `<li class="site">
  <span class="dot ${state}" aria-hidden="true"></span>
  <span class="what"><a href="${esc(s.url)}">${esc(s.name)}</a><span class="sub">${esc(s.about)}</span></span>
  <span class="days" aria-hidden="true">${bars(u)}</span>
  <span class="pct"><span class="state ${state}">${esc(label)}</span><span>${pct(u.pct30)}</span></span>
</li>`;
    })
    .join("\n");
}

// What the bars and percentages cover, judged only on the rows the page shows: the whole 30 days once
// these sites were checked before the first bar, until then the real start.
function coverage({ up, first, from }: Measured, ids: readonly string[]) {
  const shown = up.filter((u) => ids.includes(u.id));
  const ts = Math.max(0, ...shown.map((u) => u.checked ?? 0));
  const starts = ids.map((id) => first.get(id)).filter((t) => t !== undefined);
  if (!ts || !starts.length) return "Prvá kontrola o chvíľu.";
  const since = Math.min(...starts);
  const day = (t: number) => new Date(t * 1000).toLocaleDateString("sk-SK", { day: "numeric", month: "numeric", year: "numeric", timeZone: "Europe/Bratislava" });
  const gaps = shown.some((u) => u.days.some((d) => d === null));
  const span = since > from
    ? `Meria sa od ${day(since)}, percentá sú odvtedy. Každý pásik je jeden deň, tmavé dni sú bez meraní.`
    : `Dostupnosť za posledných 30 dní, každý pásik je jeden deň${gaps ? ", tmavé dni sú bez meraní" : ""}.`;
  return `${span} Posledná kontrola ${clock(ts)}.`;
}
const PUBLIC = SITES.filter((s) => s.open).map((s) => s.id);
const ALL = SITES.map((s) => s.id);

const head = (title: string) => `<!doctype html>
<html lang="sk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="Karchi zo Žiliny: moje stránky, projekty a či práve bežia.">
<link rel="preload" href="/static/DepartureMono-Regular.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/karchi-tokens.css?v=${TOKENS_V}">
<link rel="stylesheet" href="/static/style.css?v=${CSS_V}">
<link rel="icon" href="/static/icon.svg" type="image/svg+xml">
</head>
<body>`;

export function home(m: Measured, repos: Repo[]) {
  return `${head("Karchi")}
<header class="top">
  <h1>Karchi</h1>
  <p class="bio">Žilina. Študujem duálne v eSYST, kde robím na SPOTREXe, portáli s diaľkovými odpočtami vodomerov a rozdeľovačov tepla v bytových domoch. Popri tom staviam Linux a nástroje pre AI agentov.</p>
  <nav class="links" aria-label="Odkazy">
${PROFILES.map((p) => (p.url ? `    <a class="net ${p.cls}" href="${p.url}"><b>${p.net}</b> ${esc(p.handle)}</a>` : `    <span class="net ${p.cls}"><b>${p.net}</b> ${esc(p.handle)}</span>`)).join("\n")}
    <a href="/stroje">Stroje</a>
  </nav>
</header>
<main>
  <section aria-labelledby="h-stranky">
    <h2 id="h-stranky">Stránky</h2>
    <p class="hint">${esc(coverage(m, PUBLIC))}</p>
    <ul class="sites">
${siteRows(m, true)}
    </ul>
  </section>
  <section aria-labelledby="h-projekty">
    <h2 id="h-projekty">Projekty</h2>
    <p class="hint">Všetko verejné na GitHube, naposledy upravené navrchu.</p>
    ${repos.length ? `<ul class="cards">\n${cards(repos)}\n    </ul>` : `<p>Zoznam z <a href="https://github.com/Gooder24">GitHubu</a> sa práve načítava.</p>`}
  </section>
</main>
<footer class="foot">dvoriste.xyz beží na starom notebooku HP 620.</footer>
</body>
</html>`;
}

// The app Stroje (x270: karchi-stroje in karchi-os): one row of parts over both pages; Ctrl+1 to 5 open them.
const PARTS = [
  ["prehlad", "Prehľad", "/stroje/zive#prehlad"],
  ["disky", "Disky a súbory", "/stroje/disky"],
  ["procesy", "Procesy", "/stroje/zive#procesy"],
  ["ai", "AI", "/stroje/zive#ai"],
  ["weby", "Weby", "/stroje/zive#weby"],
] as const;
const parts = (now: string) => `<nav class="tabs" id="tabs" aria-label="Časti">${PARTS.map(([id, name, href], i) =>
  `<a href="${href}" data-part="${id}" title="Ctrl+${i + 1}"${id === now ? ` aria-current="page"` : ""}>${name}</a>`).join("")}</nav>`;

export function stroje(m: Measured, user: string) {
  return `${head("Stroje – Karchi")}
<header class="top">
  <h1><a href="/stroje" class="home">Stroje</a></h1>
  ${parts("prehlad")}
</header>
<main>
<div data-tab="prehlad">
  <p class="hint" id="stamp">Načítavam zaťaženie…</p>
  <section aria-labelledby="h-pozor">
    <h2 id="h-pozor">Vyžaduje pozornosť</h2>
    <ul class="alerts" id="alerts" aria-live="polite"><li class="calm">Načítavam…</li></ul>
  </section>
  <section aria-labelledby="h-stroje">
    <h2 id="h-stroje">Zaťaženie</h2>
    <div class="jobs" id="jobs" hidden></div>
    <div class="machines" id="machines"></div>
  </section>
  <section aria-labelledby="h-ulozisko">
    <h2 id="h-ulozisko">Úložisko</h2>
    <p class="hint" id="disks-sum">Načítavam disky…</p>
    <ul class="disks" id="disks"></ul>
  </section>
</div>
<div data-tab="procesy" hidden>
  <section aria-labelledby="h-procesy">
    <h2 id="h-procesy">Procesy</h2>
    <p class="hint" id="procs-sum">Načítavam procesy…</p>
    <div id="procs"></div>
  </section>
</div>
<div data-tab="ai" hidden>
  <section aria-labelledby="h-ai">
    <h2 id="h-ai">AI a proxy</h2>
    <div id="proxy"><p class="hint">Načítavam stav proxy…</p></div>
    <div class="pick" role="group" aria-label="Obdobie spotreby">
      <button type="button" data-days="7" aria-pressed="true">7 dní</button>
      <button type="button" data-days="30" aria-pressed="false">30 dní</button>
    </div>
    <div id="tokens"></div>
  </section>
</div>
<div data-tab="weby" hidden>
  <section aria-labelledby="h-vsetky">
    <h2 id="h-vsetky">Všetky stránky</h2>
    <p class="hint">Aj tie, ktoré na hlavnej stránke nie sú. ${esc(coverage(m, ALL))}</p>
    <ul class="sites">
${siteRows(m, true)}
${siteRows(m, false)}
    </ul>
  </section>
  <nav class="links account" aria-label="Účet">
    <span class="who">${esc(user)}</span>
    <a href="/stroje/heslo">Zmeniť heslo</a>
    <form method="post" action="/stroje/odhlasenie"><button>Odhlásiť</button></form>
  </nav>
</div>
</main>
<script type="module" src="/stroje/app.js"></script>
</body>
</html>`;
}

// What fills the disks of the machines and a search over every file name; src/client/disky.ts fills it in.
export function disky() {
  return `${head("Disky – Karchi")}
<header class="top">
  <h1><a href="/stroje" class="home">Stroje</a></h1>
  ${parts("disky")}
</header>
<main>
  <p class="hint" id="stamp">Načítavam disky…</p>
  <form class="fsearch" role="search" id="search">
    <label for="q">Hľadaj súbor alebo priečinok na všetkých strojoch <kbd>Ctrl+K</kbd></label>
    <input id="q" name="q" type="search" autocomplete="off" spellcheck="false" autofocus>
  </form>
  <div id="hits" aria-live="polite"></div>
  <div id="view">
    <nav class="picks" id="picks" aria-label="Stroje"></nav>
    <section id="machine"></section>
    <section aria-labelledby="h-priecinky">
      <h2 id="h-priecinky">Priečinky</h2>
      <nav class="crumbs" id="crumbs" aria-label="Cesta"></nav>
      <div id="folder"></div>
    </section>
    <section aria-labelledby="h-subory">
      <h2 id="h-subory">Najväčšie súbory</h2>
      <div id="biggest"></div>
    </section>
  </div>
</main>
<script type="module" src="/stroje/disky.js"></script>
</body>
</html>`;
}

// The login form of /stroje/zive and /stroje/disky (`disky`: where to go after it); `error` is shown above it after a failed try.
export function prihlasenie(error = "", disky = false) {
  return `${head("Prihlásenie – Karchi")}
<header class="top">
  <h1><a href="/stroje" class="home">Stroje</a></h1>
  <p class="bio">Zaťaženie, procesy a súbory strojov vidí len Karchi.</p>
</header>
<main>
  <form class="login" method="post" action="/stroje/prihlasenie${disky ? "?kam=disky" : ""}">
    ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
    <label for="meno">Meno</label>
    <input id="meno" name="meno" autocomplete="username" autocapitalize="none" spellcheck="false" required autofocus>
    <label for="heslo">Heslo</label>
    <input id="heslo" name="heslo" type="password" autocomplete="current-password" required>
    <button>Prihlásiť</button>
  </form>
</main>
</body>
</html>`;
}

// New name and password. `needOld`: the visitor is signed in over the internet and must give the current password;
// from the tailnet it is not asked (first setup, forgotten password).
export function heslo({ name, needOld, error = "", done = false }: { name: string; needOld: boolean; error?: string; done?: boolean }) {
  const body = done
    ? `<p class="bio">Uložené. Prihlás sa na <a href="https://dvoriste.xyz/stroje/zive">dvoriste.xyz/stroje/zive</a> menom ${esc(name)}.</p>`
    : `<form class="login" method="post" action="/stroje/heslo">
    ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
    <label for="meno">Meno</label>
    <input id="meno" name="meno" value="${esc(name)}" autocomplete="username" autocapitalize="none" spellcheck="false" required>
    ${needOld ? `<label for="stare">Súčasné heslo</label>
    <input id="stare" name="stare" type="password" autocomplete="current-password" required>` : ""}
    <label for="nove">Nové heslo</label>
    <input id="nove" name="nove" type="password" autocomplete="new-password" minlength="8" required>
    <label for="znova">Nové heslo znova</label>
    <input id="znova" name="znova" type="password" autocomplete="new-password" minlength="8" required>
    <button>Uložiť</button>
  </form>`;
  return `${head("Heslo – Karchi")}
<header class="top">
  <h1><a href="/" class="home">Karchi</a> / Heslo</h1>
  <p class="bio">${needOld ? "Nové meno a heslo na stránku Procesy. Všade inde ťa to odhlási." : "Nastavenie z tvojho stroja cez Tailscale, staré heslo netreba. Všade ťa to odhlási."}</p>
</header>
<main>
  ${body}
</main>
</body>
</html>`;
}
