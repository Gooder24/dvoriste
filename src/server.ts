// dvoriste.xyz: Karchi's home page with his sites' uptime, /stroje with the public encyclopedia of his machines (src/wiki.ts),
// and /stroje/zive (behind a name and password, src/auth.ts) with the live load of his machines, their processes, and /stroje/disky with what fills their disks (src/disks.ts) and a search over their files (src/files.ts). The songbook shares the host: Apache on hp (/etc/apache2/sites-available/spevnik.conf)
// sends only /, /static, /stroje and /robots.txt here and serves every other path itself. Runs in Node 24 (hp's Celeron has no SSE4.2, so Bun cannot run there):
//   bun run build && node src/server.ts      env: PORT, HOST, DB, STATS_URL, STATS_CA
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { ai } from "./ai.ts";
import { attention, type Scan } from "./attention.ts";
import { dataDirOf, makeAuth } from "./auth.ts";
import { makeDisks } from "./disks.ts";
import { makeFiles } from "./files.ts";
import { machines } from "./machines.ts";
import { processes } from "./processes.ts";
import { disky, heslo, prihlasenie, stroje } from "./app.ts";
import { home } from "./pages.ts";
import { makeRepos } from "./repos.ts";
import { checkAll, firstChecks, openDb, uptime, windowStart } from "./sites.ts";
import { volumes } from "./volumes.ts";
import { wiki } from "./wiki.ts";

const PORT = Number(process.env.PORT ?? 8096);
const HOST = process.env.HOST ?? "127.0.0.1";
const DB = process.env.DB ?? "data/uptime.sqlite";
const db = openDb(DB);
const auth = makeAuth(dataDirOf(DB));
const repos = makeRepos(dataDirOf(DB));
const files = makeFiles(join(dataDirOf(DB), "subory.sqlite"));
const disks = makeDisks(join(dataDirOf(DB), "disky.sqlite"));
const ROOT = new URL("..", import.meta.url).pathname;
const TYPES: Record<string, string> = { ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain", ".js": "text/javascript" };
const PRIVATE = { "cache-control": "private, no-store", "x-robots-tag": "noindex" };
const HTML = "text/html; charset=utf-8";
// The load, processes and files; only for Karchi. Everything under /stroje that is not an article asks for the login.
const LIVE = "/stroje/zive";
const DISKS = "/stroje/disky"; // the login returns to it

// The clients of LIVE and DISKS, compiled from src/client by `bun run build`.
const appJs = await readFile(join(ROOT, "dist/stroje.js"));
const disksJs = await readFile(join(ROOT, "dist/disky.js"));

// The pages read one snapshot, rebuilt after every check, so a visit costs no query on hp's slow CPU.
const measure = () => ({ up: uptime(db), first: firstChecks(db), from: windowStart(db).from });
let snapshot = measure();
const measured = () => snapshot;

// Cache the rendered home page until snapshot, repos, or the Bratislava calendar day (used by ago()) changes.
let homeCache: { snapshot: typeof snapshot; repos: ReturnType<typeof repos>; day: string; html: Buffer } | null = null;
function cachedHome() {
  const r = repos();
  const day = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Bratislava" });
  if (!homeCache || homeCache.snapshot !== snapshot || homeCache.repos !== r || homeCache.day !== day) {
    homeCache = { snapshot, repos: r, day, html: Buffer.from(home(snapshot, r)) };
  }
  return homeCache.html;
}

let checking = false;
async function check() {
  if (checking) return;
  checking = true;
  const started = Date.now();
  try {
    await checkAll(db);
    snapshot = measure();
  } catch (e) {
    console.error("uptime check failed", e);
  } finally {
    checking = false;
    // Keep a 1-minute cadence from the start of each run without overlapping.
    setTimeout(check, Math.max(1000, 60_000 - (Date.now() - started))).unref();
  }
}
void check();

function send(res: ServerResponse, status: number, type: string, body: string | Buffer, headers: Record<string, string> = {}) {
  res.writeHead(status, { "content-type": type, "cache-control": "no-cache", ...headers });
  res.end(body);
}
const redirect = (res: ServerResponse, status: number, to: string, headers: Record<string, string> = {}) => {
  res.writeHead(status, { location: to, ...headers });
  res.end();
};

// A small urlencoded form body; anything over 4 KB is cut off.
async function form(req: IncomingMessage) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4096) break;
  }
  return new URLSearchParams(body);
}
// Cloudflare gives the visitor's address; Apache adds it to X-Forwarded-For when the request comes over the tailnet.
const ipOf = (req: IncomingMessage) =>
  String(req.headers["cf-connecting-ip"] ?? String(req.headers["x-forwarded-for"] ?? "").split(",")[0] ?? "").trim() || (req.socket.remoteAddress ?? "");

// A request from one of Karchi's machines over Tailscale straight to Apache on hp (http://<hp Tailscale address>:8088):
// it has no Cloudflare header, the last X-Forwarded-For entry, which Apache adds itself, is a tailnet address, and it
// names hp's address as the host, so a page whose own domain was pointed at hp (DNS rebinding) is not let in.
const TAILNET_HOST = process.env.TAILNET_HOST ?? "hp-620:8088";  // the real address is set in the service unit on hp (Environment=), not in this public repo
const peerOf = (req: IncomingMessage) => String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)?.trim() ?? "";
function fromTailnet(req: IncomingMessage) {
  if (req.headers["cf-connecting-ip"] !== undefined) return false;
  if ((req.headers.host ?? "").toLowerCase() !== TAILNET_HOST) return false;
  const peer = peerOf(req);
  const v4 = /^100\.(\d+)\.\d+\.\d+$/.exec(peer);
  return (v4 !== null && Number(v4[1]) >= 64 && Number(v4[1]) <= 127) || peer.toLowerCase().startsWith("fd7a:115c:a1e0:");
}

// Karchi's own notebook, by its tailnet address: the app Stroje on it opens /stroje/vstup there and is signed in by itself.
const TRUSTED = (process.env.TRUSTED_PEERS ?? "").split(",").filter(Boolean); // set in the service unit on hp, like TAILNET_HOST
const PUBLIC = process.env.PUBLIC_URL ?? "https://dvoriste.xyz";

// A form sent by some other site the browser has open (CSRF): the browser marks it with Sec-Fetch-Site or Origin.
function crossSite(req: IncomingMessage) {
  const site = req.headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin" && site !== "none") return true;
  const origin = req.headers.origin;
  if (origin === undefined) return false;
  try {
    const o = new URL(origin);
    const port = o.protocol === "https:" ? ":443" : ":80"; // the default port of the origin's own scheme
    const host = (req.headers.host ?? "").toLowerCase();
    return o.host !== (host.endsWith(port) ? host.slice(0, -port.length) : host);
  } catch {
    return true;
  }
}

// The load with what needs attention. The list of processes and the file scan may fail on their own: the page still
// shows the rest and says what it does not know.
async function overview() {
  const load = await machines();
  const procs = await processes().catch((e: unknown) => (console.error("processes failed", e), null));
  let scans: Scan[] | null = null;
  try {
    scans = files.scans();
  } catch (e) {
    console.error("files failed", e);
  }
  let summary: ReturnType<typeof disks.summary> = [];
  try {
    summary = disks.summary();
  } catch (e) {
    console.error("disks failed", e);
  }
  const known = snapshot.up.filter((u) => u.up !== null);
  const { proxy, ...shown } = load;
  return {
    ...shown,
    attention: attention({ ...load, procs, scans, now: Date.now() }),
    volumes: volumes(load.machines, summary),
    /** When the disks were last scanned, and how Karchi's websites are. */
    scanned: Math.max(0, ...summary.map((s) => s.at)),
    sites: { up: known.filter((u) => u.up).length, all: known.length, at: Math.max(0, ...known.map((u) => u.checked ?? 0)) * 1000 },
    at: Date.now(),
  };
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://x");
    const path = url.pathname;
    if (req.method === "POST" && crossSite(req)) return send(res, 403, "text/plain; charset=utf-8", "Formulár z inej stránky.", PRIVATE);
    if ((req.headers.host ?? "").toLowerCase() === "www.dvoriste.xyz") return redirect(res, 301, `https://dvoriste.xyz${path}${url.search}`);

    if (path === "/") return send(res, 200, HTML, cachedHome());
    if (path === "/robots.txt") return send(res, 200, "text/plain", "User-agent: *\nDisallow:\n");
    // The RSS feed zber/limity.ts writes once a day, which Weft's Feed reads.
    if (path === "/static/limity.xml") {
      const body = await readFile(join(dataDirOf(DB), "limity.xml")).catch(() => null);
      return body ? send(res, 200, "application/rss+xml; charset=utf-8", body) : send(res, 404, "text/plain; charset=utf-8", "Nenájdené");
    }
    if (path.startsWith("/static/") && /^[\w.-]+$/.test(path.slice(8))) {
      const name = path.slice(8);
      const body = await readFile(join(ROOT, "static", name)).catch(() => null);
      if (body) return send(res, 200, TYPES[extname(name)] ?? "application/octet-stream", body, { "cache-control": "public, max-age=86400" });
      return send(res, 404, "text/plain; charset=utf-8", "Nenájdené");
    }
    const article = wiki.get(path.replace(/\/$/, ""));
    if (article) return send(res, 200, HTML, article);
    if (path === "/stroje/vstup") {
      if (fromTailnet(req)) {
        const ticket = TRUSTED.includes(peerOf(req)) ? auth.ticket() : null;
        return redirect(res, 303, `${PUBLIC}/stroje/vstup${ticket ? `?t=${ticket}` : ""}`, PRIVATE);
      }
      const cookie = auth.redeem(url.searchParams.get("t") ?? "");
      return redirect(res, 303, LIVE, cookie ? { "set-cookie": cookie, ...PRIVATE } : PRIVATE); // without one LIVE asks for the login
    }
    if (path === "/stroje/prihlasenie") {
      const back = url.searchParams.get("kam") === "disky" ? DISKS : LIVE;
      if (req.method === "POST") {
        const f = await form(req);
        const cookie = await auth.attempt(ipOf(req), f.get("meno") ?? "", f.get("heslo") ?? "");
        if (cookie === "wait") return send(res, 429, HTML, prihlasenie("Too many attempts. Try again in 15 minutes.", back === DISKS), PRIVATE);
        if (cookie === null) return send(res, 401, HTML, prihlasenie("Wrong name or password.", back === DISKS), PRIVATE);
        return redirect(res, 303, back, { "set-cookie": cookie, ...PRIVATE });
      }
      if (auth.user(req.headers.cookie)) return redirect(res, 303, back, PRIVATE);
      return send(res, 200, HTML, prihlasenie("", back === DISKS), PRIVATE);
    }
    // New name and password: from the tailnet without the old one (first setup, forgotten password),
    // from anywhere else only signed in and with the old password.
    if (path === "/stroje/heslo") {
      const tailnet = fromTailnet(req);
      const user = auth.user(req.headers.cookie);
      if (!tailnet && user === null) return redirect(res, 303, "/stroje/prihlasenie", PRIVATE);
      const name = user ?? auth.current() ?? "";
      const needOld = !tailnet;
      if (req.method !== "POST") return send(res, 200, HTML, heslo({ name, needOld }), PRIVATE);
      const f = await form(req);
      const meno = (f.get("meno") ?? "").trim();
      const nove = f.get("nove") ?? "";
      const again = (error: string, status = 400) => send(res, status, HTML, heslo({ name: meno || name, needOld, error }), PRIVATE);
      if (!meno) return again("Enter a name.");
      if (nove.length < 8) return again("The password needs at least 8 characters.");
      if (nove !== (f.get("znova") ?? "")) return again("The passwords do not match.");
      if (needOld) {
        const ok = await auth.attempt(ipOf(req), name, f.get("stare") ?? "");
        if (ok === "wait") return again("Too many attempts. Try again in 15 minutes.", 429);
        if (ok === null) return again("The current password is wrong.", 401);
      }
      const cookie = await auth.set(meno, nove);
      // Over the tailnet the page is plain http, where the browser drops a Secure cookie: sign in on the real address.
      if (tailnet) return send(res, 200, HTML, heslo({ name: meno, needOld, done: true }), PRIVATE);
      return redirect(res, 303, LIVE, { "set-cookie": cookie, ...PRIVATE });
    }
    if (path === "/stroje/odhlasenie" && req.method === "POST") return redirect(res, 303, "/stroje", { "set-cookie": auth.logout(), ...PRIVATE });
    if (path.startsWith("/stroje/")) {
      const user = auth.user(req.headers.cookie);
      if (user === null) {
        if (path === LIVE) return redirect(res, 303, "/stroje/prihlasenie", PRIVATE);
        if (path === DISKS) return redirect(res, 303, "/stroje/prihlasenie?kam=disky", PRIVATE);
        return send(res, 401, "text/plain; charset=utf-8", "Sign in at dvoriste.xyz/stroje/zive.", PRIVATE);
      }
      if (path === LIVE) return send(res, 200, HTML, stroje(measured(), user), PRIVATE);
      if (path === DISKS) return send(res, 200, HTML, disky(user), PRIVATE);
      if (path === "/stroje/disky.js") return send(res, 200, "text/javascript; charset=utf-8", disksJs, PRIVATE);
      if (path === "/stroje/app.js") return send(res, 200, "text/javascript; charset=utf-8", appJs, PRIVATE);
      if (path === "/stroje/api") {
        try {
          return send(res, 200, "application/json", JSON.stringify(await overview()), PRIVATE);
        } catch (e) {
          console.error("machines failed", e);
          return send(res, 502, "application/json", JSON.stringify({ error: "The collector on asus does not answer." }), PRIVATE);
        }
      }
      if (path === "/stroje/ai") {
        try {
          return send(res, 200, "application/json", JSON.stringify(await ai()), PRIVATE);
        } catch (e) {
          console.error("ai failed", e);
          return send(res, 502, "application/json", JSON.stringify({ error: "The collector on asus does not answer." }), PRIVATE);
        }
      }
      if (path === "/stroje/procesy") {
        try {
          return send(res, 200, "application/json", JSON.stringify(await processes()), PRIVATE);
        } catch (e) {
          console.error("processes failed", e);
          return send(res, 502, "application/json", JSON.stringify({ error: "The collector on asus does not answer." }), PRIVATE);
        }
      }
      if (path.startsWith("/stroje/disky/") || path.startsWith("/stroje/subory/")) {
        const json = (body: unknown, status = 200) => send(res, status, "application/json", JSON.stringify(body), PRIVATE);
        const q = (url.searchParams.get("q") ?? "").slice(0, 100);
        const at = [url.searchParams.get("m") ?? "", url.searchParams.get("p") ?? ""] as const;
        try {
          if (path === "/stroje/disky/stroje") return json({ machines: disks.summary() });
          if (path === "/stroje/disky/najvacsie") return json({ files: disks.biggest(at[0]) });
          if (path === "/stroje/disky/hladaj") return json(disks.search(q));
          if (path === "/stroje/subory/hladaj") return json(files.search(q));
          if (path === "/stroje/disky/priecinok" || path === "/stroje/subory/priecinok") {
            const folder = path.startsWith(DISKS) ? disks.folder(...at) : files.folder(...at);
            return folder ? json(folder) : json({ error: "There is no such folder in the list." }, 404);
          }
        } catch (e) {
          console.error("files failed", e);
          return json({ error: e instanceof Error && e.message.startsWith("The list") ? e.message : "The list of files cannot be read." }, 503);
        }
      }
      return send(res, 404, "text/plain; charset=utf-8", "Nenájdené", PRIVATE);
    }
    return send(res, 404, "text/plain; charset=utf-8", "Nenájdené");
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, "text/plain; charset=utf-8", "Chyba servera");
  }
}).listen(PORT, HOST, () => console.log(`dvoriste on http://${HOST}:${PORT}`));
