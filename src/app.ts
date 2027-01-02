// The app Stroje (on x270 a window of its own: karchi-stroje in karchi-os): /stroje/zive with its parts, /stroje/disky
// and the login. Its look follows Columbia, Ben Davis's fleet dashboard, and is not that of the rest of
// dvoriste.xyz, so it has its own stylesheet (static/stroje.css) and fonts. src/client fills the pages in.
import { line, type Line } from "./ikony.ts";
import { bars, coverage, esc, pct, version, type Measured } from "./pages.ts";
import { SITES, type Uptime } from "./sites.ts";

const CSS_V = version("stroje.css");

const head = (title: string) => `<!doctype html>
<html lang="sk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="theme-color" content="#111111">
<link rel="preload" href="/static/IBMPlexSans-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/stroje.css?v=${CSS_V}">
<link rel="icon" href="/static/stroje.svg" type="image/svg+xml">
</head>
<body>`;

// A stack of plates seen from the corner: the sign of the app, and a row of them behind the title.
const rhomb = (x: number, y: number, w: number) => `M${x} ${y - w / 4}l${w / 2} ${w / 4}l${-w / 2} ${w / 4}l${-w / 2} ${-w / 4}z`;
const LOGO = `<svg class="logo" viewBox="0 0 28 30" aria-hidden="true"><path class="gold" d="${rhomb(14, 7.5, 9)}"/><path d="${rhomb(14, 7.5, 25)}M1.5 13l12.5 6.3L26.5 13M1.5 18l12.5 6.3L26.5 18M1.5 23l12.5 6.3L26.5 23"/></svg>`;
const STACKS = [[62, 42, .5], [183, 14, .9], [304, 42, .9], [425, 14, .9], [546, 42, .5]] as const;
const ART = `<svg class="art" viewBox="0 0 610 92" aria-hidden="true"><path class="wire" d="M0 0l62 31L183 -14M62 42L183 14l121 28L425 14l121 28M123 0v92M244 0v92M365 0v92M486 0v92"/>${STACKS.map(([x, y, o]) =>
  `<g opacity="${o}">${Array.from({ length: 10 }, (_, i) => `<path d="${rhomb(x, y + i * 5, 94)}" opacity="${(1 - i * .07).toFixed(2)}"/>`).join("")}<path class="gold" d="${rhomb(x, y, 23)}"/></g>`).join("")}</svg>`;

// Ctrl+1 to 7 open the parts in this order (src/client/spolocne.ts).
const PARTS: readonly [id: string, name: string, title: string, icon: Line, href: string][] = [
  ["prehlad", "Prehľad", "Prehľad strojov", "prehlad", "/stroje/zive#prehlad"],
  ["zataz", "Záťaž", "Záťaž", "stroj", "/stroje/zive#zataz"],
  ["procesy", "Procesy", "Procesy", "proces", "/stroje/zive#procesy"],
  ["disky", "Disky", "Disky", "disk", "/stroje/disky"],
  ["tokeny", "Tokeny", "Tokeny", "tokeny", "/stroje/zive#tokeny"],
  ["proxy", "Proxy", "Proxy", "proxy", "/stroje/zive#proxy"],
  ["weby", "Weby", "Weby", "web", "/stroje/zive#weby"],
];
const top = (now: string, user: string) => `<header class="bar"><div class="wrap">
  <a class="brand" href="/stroje/zive">${LOGO}Stroje</a>
  <nav id="tabs" aria-label="Časti">${PARTS.map(([id, name, title, icon, href], i) =>
    `<a href="${href}" data-part="${id}" data-title="${title}" title="Ctrl+${i + 1}"${id === now ? ` aria-current="page"` : ""}>${line(icon)}${name}</a>`).join("")}</nav>
  <details class="menu"><summary aria-label="Účet" title="Účet">${line("ucet")}</summary><div>
    <p>${esc(user)}</p>
    <a href="/stroje">Encyklopédia strojov</a>
    <a href="/stroje/heslo">Zmeniť heslo</a>
    <form method="post" action="/stroje/odhlasenie"><button>Odhlásiť</button></form>
  </div></details>
</div></header>
<div class="title wrap">${ART}
  <h1 id="title">${PARTS.find((p) => p[0] === now)![2]}</h1>
  <p class="live"><span id="live" aria-live="polite">Načítavam</span><time id="stamp"></time><button type="button" id="reload" aria-label="Obnoviť" title="Obnoviť">${line("obnov")}</button></p>
</div>`;

function siteRow(u: Uptime) {
  const s = SITES.find((x) => x.id === u.id)!;
  const [cls, label] = u.up === null ? ["", "nemerané"] : u.up ? ["ok", "beží"] : ["bad", "nedostupná"];
  return `<li><span class="name"><a href="${esc(s.url)}">${esc(s.name)}${line("von")}</a><small>${esc(s.about)}</small></span><span class="state ${cls}">${label}</span><span class="days" aria-hidden="true">${bars(u)}</span><span class="v">${pct(u.pct30)}</span></li>`;
}

export function stroje(m: Measured, user: string) {
  const known = m.up.filter((u) => u.up !== null);
  const up = known.filter((u) => u.up).length;
  return `${head("Stroje – Karchi")}
${top("prehlad", user)}
<main class="wrap">
<div data-tab="prehlad">
  <div class="stats" id="stats"></div>
  <div class="cols">
    <section id="chart" aria-label="Zaťaženie za poslednú hodinu"><p class="hint">Načítavam zaťaženie…</p></section>
    <section aria-labelledby="h-pozor">
      <h2 id="h-pozor">Vyžaduje pozornosť <span class="n" id="alerts-n"></span></h2>
      <ul class="rows alerts" id="alerts" aria-live="polite"></ul>
    </section>
  </div>
  <ul class="rows jobs" id="jobs" aria-label="Ťažké úlohy na asuse" hidden></ul>
  <section aria-labelledby="h-sluzby">
    <h2 id="h-sluzby">Služby</h2>
    <ul class="rows services" id="services"></ul>
  </section>
</div>
<div data-tab="zataz" hidden>
  <section aria-labelledby="h-stroje">
    <div class="tools"><h2 id="h-stroje">Stroje</h2>
      <div class="seg" role="group" aria-label="Čo ukázať" id="views"><button type="button" data-view="teraz" aria-pressed="true">Teraz</button><button type="button" data-view="maxima" aria-pressed="false">Maximá za 24 h</button><button type="button" data-view="system" aria-pressed="false">Systém</button></div></div>
    <div class="scroll" id="machines"></div>
  </section>
  <section aria-labelledby="h-hodina">
    <div class="tools"><h2 id="h-hodina">Procesor za poslednú hodinu</h2><p class="scale" aria-hidden="true">voľný <i class="h0"></i><i class="h1"></i><i class="h2"></i><i class="h3"></i> vyťažený</p></div>
    <div id="heat"></div>
  </section>
</div>
<div data-tab="procesy" hidden>
  <div class="stats" id="procs-stats"></div>
  <section aria-labelledby="h-procesy">
    <div class="tools"><h2 id="h-procesy">Podľa strojov</h2><nav class="seg" id="procs-nav" aria-label="Skočiť na stroj"></nav></div>
    <p class="hint" id="procs-sum">Načítavam procesy…</p>
    <div id="procs"></div>
  </section>
</div>
<div data-tab="tokeny" hidden>
  <div class="tools first"><div class="seg" role="group" aria-label="Obdobie"><button type="button" data-days="7" aria-pressed="true">7 dní</button><button type="button" data-days="30" aria-pressed="false">30 dní</button></div></div>
  <div id="tokens"><p class="hint">Načítavam spotrebu…</p></div>
</div>
<div data-tab="proxy" hidden>
  <div id="h-ai"></div>
  <div id="accounts"><p class="hint">Načítavam stav proxy…</p></div>
</div>
<div data-tab="weby" hidden>
  <div class="stats two"><div class="stat"><h3>${line("web")}Weby</h3><p class="big">${up}<small>/ ${known.length}</small></p><p class="sub">beží teraz</p><span class="ticks">${known.map((u) => `<i class="${u.up ? "ok" : "bad"}"></i>`).join("")}</span></div>
  <p class="hint">${esc(coverage(m, SITES.map((s) => s.id)))}</p></div>
  <section aria-labelledby="h-vsetky">
    <h2 id="h-vsetky">Všetky stránky</h2>
    <ul class="rows sites">${SITES.map((s) => siteRow(m.up.find((u) => u.id === s.id)!)).join("")}</ul>
  </section>
</div>
</main>
<script type="module" src="/stroje/app.js"></script>
</body>
</html>`;
}

// What fills the disks of the machines and a search over every file name; src/client/disky.ts fills it in.
export function disky(user: string) {
  return `${head("Disky – Karchi")}
${top("disky", user)}
<main class="wrap">
  <form class="fsearch" role="search" id="search">
    ${line("hladaj")}<input id="q" name="q" type="search" aria-label="Hľadaj súbor alebo priečinok na všetkých strojoch" placeholder="Hľadaj súbor alebo priečinok na všetkých strojoch" autocomplete="off" spellcheck="false" autofocus><kbd>Ctrl+K</kbd>
  </form>
  <div id="hits" aria-live="polite"></div>
  <div id="view">
    <div id="total"></div>
    <div class="tools under"><nav class="under" id="filter" aria-label="Ktoré stroje"></nav>
      <label>Zoradiť <select id="sort"><option value="plne">Najplnejšie</option><option value="volne">Najmenej voľného</option><option value="meno">Podľa mena</option></select></label></div>
    <div id="disks"></div>
    <section id="machine"></section>
    <div class="cards">
      <section class="card" aria-labelledby="h-casti"><h2 id="h-casti">Čo zaberá miesto</h2><div id="parts"></div></section>
      <section class="card" aria-labelledby="h-subory"><h2 id="h-subory">Najväčšie súbory</h2><div id="biggest"></div></section>
    </div>
    <section aria-labelledby="h-priecinky">
      <h2 id="h-priecinky">Priečinky</h2>
      <nav class="crumbs" id="crumbs" aria-label="Cesta"></nav>
      <div id="folder"></div>
    </section>
  </div>
  <div id="tip" hidden></div>
</main>
<script type="module" src="/stroje/disky.js"></script>
</body>
</html>`;
}

const plain = (title: string, intro: string, body: string) => `${head(`${title} – Karchi`)}
<header class="bar"><div class="wrap"><a class="brand" href="/stroje">${LOGO}Stroje</a></div></header>
<div class="title wrap">${ART}<h1>${title}</h1></div>
<main class="wrap">
  <p class="hint">${intro}</p>
  ${body}
</main>
</body>
</html>`;
const wrong = (error: string) => (error ? `<p class="error" role="alert">${esc(error)}</p>` : "");

// The login form of /stroje/zive and /stroje/disky (`disky`: where to go after it); `error` is shown above it after a failed try.
export function prihlasenie(error = "", disky = false) {
  return plain("Prihlásenie", "Zaťaženie, procesy a súbory strojov vidí len Karchi.", `<form class="login" method="post" action="/stroje/prihlasenie${disky ? "?kam=disky" : ""}">
    ${wrong(error)}
    <label for="meno">Meno</label>
    <input id="meno" name="meno" autocomplete="username" autocapitalize="none" spellcheck="false" required autofocus>
    <label for="heslo">Heslo</label>
    <input id="heslo" name="heslo" type="password" autocomplete="current-password" required>
    <button>Prihlásiť</button>
  </form>`);
}

// New name and password. `needOld`: the visitor is signed in over the internet and must give the current password;
// from the tailnet it is not asked (first setup, forgotten password).
export function heslo({ name, needOld, error = "", done = false }: { name: string; needOld: boolean; error?: string; done?: boolean }) {
  if (done) return plain("Heslo", `Uložené. Prihlás sa na <a href="https://dvoriste.xyz/stroje/zive">dvoriste.xyz/stroje/zive</a> menom ${esc(name)}.`, "");
  return plain("Heslo", needOld ? "Nové meno a heslo do appky Stroje. Všade inde ťa to odhlási." : "Nastavenie z tvojho stroja cez Tailscale, staré heslo netreba. Všade ťa to odhlási.", `<form class="login" method="post" action="/stroje/heslo">
    ${wrong(error)}
    <label for="meno">Meno</label>
    <input id="meno" name="meno" value="${esc(name)}" autocomplete="username" autocapitalize="none" spellcheck="false" required>
    ${needOld ? `<label for="stare">Súčasné heslo</label>
    <input id="stare" name="stare" type="password" autocomplete="current-password" required>` : ""}
    <label for="nove">Nové heslo</label>
    <input id="nove" name="nove" type="password" autocomplete="new-password" minlength="8" required>
    <label for="znova">Nové heslo znova</label>
    <input id="znova" name="znova" type="password" autocomplete="new-password" minlength="8" required>
    <button>Uložiť</button>
  </form>`);
}
