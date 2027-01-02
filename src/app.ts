// The app Fleet, in English (on x270 a window of its own: karchi-stroje in karchi-os): /stroje/zive with its parts, /stroje/disky
// and the login. Its look follows Columbia, Ben Davis's fleet dashboard, and is not that of the rest of
// dvoriste.xyz, so it has its own stylesheet (static/stroje.css) and fonts. src/client fills the pages in.
import { line, type Line } from "./ikony.ts";
import { bars, esc, version, type Measured } from "./pages.ts";
import { SITES, type Uptime } from "./sites.ts";

const CSS_V = version("stroje.css");

const head = (title: string) => `<!doctype html>
<html lang="en">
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
  ["prehlad", "Overview", "Fleet overview", "prehlad", "/stroje/zive#prehlad"],
  ["zataz", "Load", "Load", "stroj", "/stroje/zive#zataz"],
  ["procesy", "Processes", "Processes", "proces", "/stroje/zive#procesy"],
  ["disky", "Storage", "Storage", "disk", "/stroje/disky"],
  ["tokeny", "Tokens", "Tokens", "tokeny", "/stroje/zive#tokeny"],
  ["proxy", "Proxy", "Proxy", "proxy", "/stroje/zive#proxy"],
  ["weby", "Websites", "Websites", "web", "/stroje/zive#weby"],
];
const top = (now: string, user: string) => `<header class="bar"><div class="wrap">
  <a class="brand" href="/stroje/zive">${LOGO}Fleet</a>
  <nav id="tabs" aria-label="Parts">${PARTS.map(([id, name, title, icon, href], i) =>
    `<a href="${href}" data-part="${id}" data-title="${title}" title="Ctrl+${i + 1}"${id === now ? ` aria-current="page"` : ""}>${line(icon)}${name}</a>`).join("")}</nav>
  <details class="menu"><summary aria-label="Account" title="Account">${line("ucet")}</summary><div>
    <p>${esc(user)}</p>
    <a href="/stroje">Machine encyclopedia</a>
    <a href="/stroje/heslo">Change password</a>
    <form method="post" action="/stroje/odhlasenie"><button>Sign out</button></form>
  </div></details>
</div></header>
<div class="title wrap">${ART}
  <h1 id="title">${PARTS.find((p) => p[0] === now)![2]}</h1>
  <p class="live"><span id="live" aria-live="polite">Loading</span><time id="stamp"></time><button type="button" id="reload" aria-label="Refresh" title="Refresh">${line("obnov")}</button></p>
</div>`;

const pct = (x: number | null) => (x === null ? "–" : x >= 0.9995 ? "100%" : `${Math.floor(x * 1000) / 10}%`);
/** What the strips and percentages cover, as coverage() in pages.ts says it in Slovak. */
function coverage({ up, first, from }: Measured) {
  const last = Math.max(0, ...up.map((u) => u.checked ?? 0));
  const starts = [...first.values()];
  if (!last || !starts.length) return "The first check comes in a moment.";
  const since = Math.min(...starts), at = (t: number, o: Intl.DateTimeFormatOptions) => new Date(t * 1000).toLocaleString("en-GB", { ...o, timeZone: "Europe/Bratislava" });
  const gaps = up.some((u) => u.days.some((d) => d === null));
  return `${since > from ? `Measured since ${at(since, { day: "numeric", month: "short", year: "numeric" })}.` : "Uptime in the last 30 days."} Each strip is one day${gaps ? ", dark days were not measured" : ""}. Last check at ${at(last, { hour: "2-digit", minute: "2-digit" })}.`;
}
function siteRow(u: Uptime) {
  const s = SITES.find((x) => x.id === u.id)!;
  const [cls, label] = u.up === null ? ["", "not measured"] : u.up ? ["ok", "online"] : ["bad", "offline"];
  return `<li><span class="name"><a href="${esc(s.url)}">${esc(s.name)}${line("von")}</a><small>${esc(s.en)}</small></span><span class="state ${cls}">${label}</span><span class="days" aria-hidden="true">${bars(u)}</span><span class="v">${pct(u.pct30)}</span></li>`;
}

export function stroje(m: Measured, user: string) {
  const known = m.up.filter((u) => u.up !== null);
  const up = known.filter((u) => u.up).length;
  return `${head("Fleet – Karchi")}
${top("prehlad", user)}
<main class="wrap">
<div data-tab="prehlad">
  <div class="stats" id="stats"></div>
  <div class="cols">
    <section id="chart" aria-label="Load in the last hour"><p class="hint">Loading…</p></section>
    <section aria-labelledby="h-pozor">
      <h2 id="h-pozor">Needs attention <span class="n" id="alerts-n"></span></h2>
      <ul class="rows alerts" id="alerts" aria-live="polite"></ul>
    </section>
  </div>
  <ul class="rows jobs" id="jobs" aria-label="Heavy jobs on asus" hidden></ul>
  <section aria-labelledby="h-sluzby">
    <h2 id="h-sluzby">Services</h2>
    <ul class="rows services" id="services"></ul>
  </section>
</div>
<div data-tab="zataz" hidden>
  <section aria-labelledby="h-stroje">
    <div class="tools"><h2 id="h-stroje">Machines</h2>
      <div class="seg" role="group" aria-label="What to show" id="views"><button type="button" data-view="teraz" aria-pressed="true">Now</button><button type="button" data-view="maxima" aria-pressed="false">24 h peaks</button><button type="button" data-view="system" aria-pressed="false">System</button></div></div>
    <div class="scroll" id="machines"></div>
  </section>
  <section aria-labelledby="h-hodina">
    <div class="tools"><h2 id="h-hodina">CPU in the last hour</h2><p class="scale" aria-hidden="true">idle <i class="h0"></i><i class="h1"></i><i class="h2"></i><i class="h3"></i> busy</p></div>
    <div id="heat"></div>
  </section>
</div>
<div data-tab="procesy" hidden>
  <div class="stats" id="procs-stats"></div>
  <section aria-labelledby="h-procesy">
    <div class="tools"><h2 id="h-procesy">By machine</h2><nav class="seg" id="procs-nav" aria-label="Jump to a machine"></nav></div>
    <p class="hint" id="procs-sum">Loading…</p>
    <div id="procs"></div>
  </section>
</div>
<div data-tab="tokeny" hidden>
  <div class="tools first"><div class="seg" role="group" aria-label="Period"><button type="button" data-days="7" aria-pressed="true">7 days</button><button type="button" data-days="30" aria-pressed="false">30 days</button></div></div>
  <div id="tokens"><p class="hint">Loading…</p></div>
</div>
<div data-tab="proxy" hidden>
  <div id="h-ai"></div>
  <div id="accounts"><p class="hint">Loading…</p></div>
</div>
<div data-tab="weby" hidden>
  <div class="stats two"><div class="stat"><h3>${line("web")}Websites</h3><p class="big">${up}<small>/ ${known.length}</small></p><p class="sub">online now</p><span class="ticks">${known.map((u) => `<i class="${u.up ? "ok" : "bad"}"></i>`).join("")}</span></div>
  <p class="hint">${esc(coverage(m))}</p></div>
  <section aria-labelledby="h-vsetky">
    <h2 id="h-vsetky">All sites</h2>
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
  return `${head("Fleet: Storage – Karchi")}
${top("disky", user)}
<main class="wrap">
  <form class="fsearch" role="search" id="search">
    ${line("hladaj")}<input id="q" name="q" type="search" aria-label="Search for a file or folder on all machines" placeholder="Search for a file or folder on all machines" autocomplete="off" spellcheck="false" autofocus><kbd>Ctrl+K</kbd>
  </form>
  <div id="hits" aria-live="polite"></div>
  <div id="view">
    <div id="total"></div>
    <div class="tools under"><nav class="under" id="filter" aria-label="Which machines"></nav>
      <label>Sort by <select id="sort"><option value="plne">Fullest</option><option value="volne">Least free</option><option value="meno">Name</option></select></label></div>
    <div id="disks"></div>
    <section id="machine"></section>
    <div class="cards">
      <section class="card" aria-labelledby="h-casti"><h2 id="h-casti">What takes up space</h2><div id="parts"></div></section>
      <section class="card" aria-labelledby="h-subory"><h2 id="h-subory">Biggest files</h2><div id="biggest"></div></section>
    </div>
    <section aria-labelledby="h-priecinky">
      <h2 id="h-priecinky">Folders</h2>
      <nav class="crumbs" id="crumbs" aria-label="Path"></nav>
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
<header class="bar"><div class="wrap"><a class="brand" href="/stroje">${LOGO}Fleet</a></div></header>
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
  return plain("Sign in", "Only Karchi can see the load, processes and files of the machines.", `<form class="login" method="post" action="/stroje/prihlasenie${disky ? "?kam=disky" : ""}">
    ${wrong(error)}
    <label for="meno">Name</label>
    <input id="meno" name="meno" autocomplete="username" autocapitalize="none" spellcheck="false" required autofocus>
    <label for="heslo">Password</label>
    <input id="heslo" name="heslo" type="password" autocomplete="current-password" required>
    <button>Sign in</button>
  </form>`);
}

// New name and password. `needOld`: the visitor is signed in over the internet and must give the current password;
// from the tailnet it is not asked (first setup, forgotten password).
export function heslo({ name, needOld, error = "", done = false }: { name: string; needOld: boolean; error?: string; done?: boolean }) {
  if (done) return plain("Password", `Saved. Sign in at <a href="https://dvoriste.xyz/stroje/zive">dvoriste.xyz/stroje/zive</a> as ${esc(name)}.`, "");
  return plain("Password", needOld ? "New name and password for Fleet. It signs you out everywhere else." : "You are on your own machine over Tailscale, so the old password is not needed. It signs you out everywhere.", `<form class="login" method="post" action="/stroje/heslo">
    ${wrong(error)}
    <label for="meno">Name</label>
    <input id="meno" name="meno" value="${esc(name)}" autocomplete="username" autocapitalize="none" spellcheck="false" required>
    ${needOld ? `<label for="stare">Current password</label>
    <input id="stare" name="stare" type="password" autocomplete="current-password" required>` : ""}
    <label for="nove">New password</label>
    <input id="nove" name="nove" type="password" autocomplete="new-password" minlength="8" required>
    <label for="znova">New password again</label>
    <input id="znova" name="znova" type="password" autocomplete="new-password" minlength="8" required>
    <button>Save</button>
  </form>`);
}
