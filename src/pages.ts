// Server-rendered HTML of dvoriste.xyz. One stylesheet, one pixel font, no client code on the home page.
import { SITES, type Uptime } from "./sites.ts";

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

export function siteRows(up: Uptime[], open: boolean) {
  return SITES.filter((s) => s.open === open)
    .map((s) => {
      const u = up.find((x) => x.id === s.id)!;
      const state = u.up === null ? "none" : u.up ? "ok" : "bad";
      const label = u.up === null ? "ešte nekontrolované" : u.up ? `beží, odpoveď ${u.ms ?? "?"} ms` : "nedostupná";
      return `<li class="site">
  <span class="dot ${state}" title="${esc(label)}"><span class="vh">${esc(label)}</span></span>
  <span class="what"><a href="${esc(s.url)}">${esc(s.name)}</a><span class="sub">${esc(s.about)}</span></span>
  <span class="days" aria-hidden="true">${bars(u)}</span>
  <span class="pct" title="dostupnosť za 30 dní">${pct(u.pct30)}</span>
</li>`;
    })
    .join("\n");
}

function lastCheck(up: Uptime[]) {
  const ts = Math.max(0, ...up.map((u) => u.checked ?? 0));
  return ts ? `Posledná kontrola ${clock(ts)}` : "Prvá kontrola o chvíľu";
}

const head = (title: string) => `<!doctype html>
<html lang="sk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="Karchi zo Žiliny: moje stránky, projekty a či práve bežia.">
<link rel="preload" href="/static/DepartureMono-Regular.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/style.css">
<link rel="icon" href="/static/icon.svg" type="image/svg+xml">
</head>
<body>`;

export function home(up: Uptime[]) {
  return `${head("Karchi")}
<header class="top">
  <h1>Karchi</h1>
  <p class="bio">Žilina. AI softvérový inžinier v eSYST, kde na diaľku odčítavame merače tepla a vody v bytovkách. Popri tom staviam Linux a nástroje pre AI agentov.</p>
  <nav class="links" aria-label="Odkazy">
    <a href="https://github.com/Gooder24">GitHub</a>
    <a href="/stroje">Stroje</a>
  </nav>
</header>
<main>
  <section aria-labelledby="h-stranky">
    <h2 id="h-stranky">Stránky</h2>
    <p class="hint">Dostupnosť za posledných 30 dní, každý pásik je jeden deň. ${esc(lastCheck(up))}.</p>
    <ul class="sites">
${siteRows(up, true)}
    </ul>
  </section>
  <section aria-labelledby="h-projekty">
    <h2 id="h-projekty">Projekty</h2>
    <ul class="projects">
${PROJECTS.map((p) => `      <li><a href="https://github.com/Gooder24/${esc(p.repo)}">${esc(p.name)}</a><span class="sub">${esc(p.about)}</span></li>`).join("\n")}
    </ul>
  </section>
</main>
<footer class="foot">dvoriste.xyz beží na starom HP 620 v obývačke.</footer>
</body>
</html>`;
}

export function stroje(up: Uptime[], email: string) {
  return `${head("Stroje – Karchi")}
<header class="top">
  <h1><a href="/" class="home">Karchi</a> / Stroje</h1>
  <p class="bio" id="stamp">Načítavam zaťaženie…</p>
  <nav class="links" aria-label="Odkazy">
    <span class="who">${esc(email)}</span>
    <a href="/cdn-cgi/access/logout">Odhlásiť</a>
  </nav>
</header>
<main>
  <section aria-labelledby="h-stroje">
    <h2 id="h-stroje">Zaťaženie</h2>
    <div class="machines" id="machines"></div>
  </section>
  <section aria-labelledby="h-vsetky">
    <h2 id="h-vsetky">Všetky stránky</h2>
    <p class="hint">Aj tie, ktoré na hlavnej stránke nie sú. ${esc(lastCheck(up))}.</p>
    <ul class="sites">
${siteRows(up, true)}
${siteRows(up, false)}
    </ul>
  </section>
</main>
<script type="module" src="/stroje/app.js"></script>
</body>
</html>`;
}
