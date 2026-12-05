// Server-rendered HTML of dvoriste.xyz. One stylesheet, one pixel font, no client code on the home page.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { SITES, type Uptime } from "./sites.ts";

// Cloudflare caches /static for a day, so the stylesheet link carries a hash of its content.
const CSS_V = createHash("sha256").update(readFileSync(new URL("../static/style.css", import.meta.url))).digest("hex").slice(0, 10);

export type Measured = { up: Uptime[]; first: Map<string, number>; from: number };

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
const clock = (ts: number) =>
  new Date(ts * 1000).toLocaleTimeString("sk-SK", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bratislava" });
export const pct = (x: number | null) => (x === null ? "–" : x >= 0.9995 ? "100 %" : `${(Math.floor(x * 1000) / 10).toLocaleString("sk-SK")} %`);

const PROJECTS = [
  { name: "Weft", repo: "weft", about: "jedna schránka pre EduPage, Messenger, Instagram, Discord, WhatsApp a mail" },
  { name: "Kalendarix", repo: "kalendarix", about: "lokálny kalendár pre dlaždicové Wayland plochy, v Ruste" },
  { name: "KarchiOS headless", repo: "karchi-os-headless-debian", about: "Debian 13 pre staré notebooky, na ktorých bežia AI agenti" },
  { name: "laptop-server", repo: "laptop-server", about: "starý notebook ako server: veko nič nerobí, nikdy nespí" },
  { name: "reboot-when-idle", repo: "reboot-when-idle", about: "reštart po aktualizácii, len keď nepracuje žiadny agent" },
  { name: "t3-time", repo: "t3-time", about: "koľko tvojho času zaberie každé vlákno v T3 Code" },
  { name: "wristlogic", repo: "wristlogic", about: "spánok a HRV z hodiniek Garmin, lokálne" },
  { name: "nápady", repo: "napady", about: "nápady na projekty aj s prieskumom, voľne na prevzatie" },
  { name: "Karchi-skills", repo: "Karchi-skills.md", about: "skills a pravidlá pre moje AI agenty" },
];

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
<link rel="stylesheet" href="/static/style.css?v=${CSS_V}">
<link rel="icon" href="/static/icon.svg" type="image/svg+xml">
</head>
<body>`;

export function home(m: Measured) {
  return `${head("Karchi")}
<header class="top">
  <h1>Karchi</h1>
  <p class="bio">Žilina. Študujem duálne v eSYST, kde robím na SPOTREXe, portáli s diaľkovými odpočtami vodomerov a rozdeľovačov tepla v bytových domoch. Popri tom staviam Linux a nástroje pre AI agentov.</p>
  <nav class="links" aria-label="Odkazy">
    <a href="https://github.com/Gooder24">GitHub</a>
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
    <ul class="projects">
${PROJECTS.map((p) => `      <li><a href="https://github.com/Gooder24/${esc(p.repo)}">${esc(p.name)}</a><span class="sub">${esc(p.about)}</span></li>`).join("\n")}
    </ul>
  </section>
</main>
<footer class="foot">dvoriste.xyz beží na starom notebooku HP 620.</footer>
</body>
</html>`;
}

export function stroje(m: Measured, user: string) {
  return `${head("Stroje – Karchi")}
<header class="top">
  <h1><a href="/" class="home">Karchi</a> / Stroje</h1>
  <p class="bio" id="stamp">Načítavam zaťaženie…</p>
  <nav class="links" aria-label="Odkazy">
    <span class="who">${esc(user)}</span>
    <form method="post" action="/stroje/odhlasenie"><button>Odhlásiť</button></form>
  </nav>
</header>
<main>
  <section aria-labelledby="h-stroje">
    <h2 id="h-stroje">Zaťaženie</h2>
    <div class="machines" id="machines"></div>
  </section>
  <section aria-labelledby="h-vsetky">
    <h2 id="h-vsetky">Všetky stránky</h2>
    <p class="hint">Aj tie, ktoré na hlavnej stránke nie sú. ${esc(coverage(m, ALL))}</p>
    <ul class="sites">
${siteRows(m, true)}
${siteRows(m, false)}
    </ul>
  </section>
</main>
<script type="module" src="/stroje/app.js"></script>
</body>
</html>`;
}

// The /stroje login form; `error` is shown above it after a failed try.
export function prihlasenie(error = "") {
  return `${head("Prihlásenie – Karchi")}
<header class="top">
  <h1><a href="/" class="home">Karchi</a> / Stroje</h1>
  <p class="bio">Zaťaženie strojov vidí len Karchi.</p>
</header>
<main>
  <form class="login" method="post" action="/stroje/prihlasenie">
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
