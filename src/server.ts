// dvoriste.xyz: Karchi's home page with his sites' uptime, and /stroje (behind Cloudflare Access) with the
// live load of his machines. Runs in Node 24 (hp's Celeron has no SSE4.2, so Bun cannot run there):
//   bun run build && node src/server.ts      env: PORT, HOST, DB, STATS_URL, STATS_CA
import { createServer, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { accessEmail } from "./access.ts";
import { machines } from "./machines.ts";
import { home, stroje } from "./pages.ts";
import { checkAll, openDb, uptime } from "./sites.ts";

const PORT = Number(process.env.PORT ?? 8096);
const HOST = process.env.HOST ?? "127.0.0.1";
const db = openDb(process.env.DB ?? "data/uptime.sqlite");
const ROOT = new URL("..", import.meta.url).pathname;
// Before 2026-12-05 the songbook lived on dvoriste.xyz itself; its old links go on to its own subdomain.
const SPEVNIK = "https://spevnik.dvoriste.xyz";
const TYPES: Record<string, string> = { ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain", ".js": "text/javascript" };
const PRIVATE = { "cache-control": "private, no-store", "x-robots-tag": "noindex" };
const HTML = "text/html; charset=utf-8";

// The /stroje client, compiled from src/client/stroje.ts by `bun run build`.
const appJs = await readFile(join(ROOT, "dist/stroje.js"));

async function check() {
  try {
    await checkAll(db);
  } catch (e) {
    console.error("uptime check failed", e);
  }
}
void check();
setInterval(check, 60_000);

function send(res: ServerResponse, status: number, type: string, body: string | Buffer, headers: Record<string, string> = {}) {
  res.writeHead(status, { "content-type": type, "cache-control": "no-cache", ...headers });
  res.end(body);
}
const redirect = (res: ServerResponse, status: number, to: string) => {
  res.writeHead(status, { location: to });
  res.end();
};

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://x");
    const path = url.pathname;
    if ((req.headers.host ?? "").toLowerCase() === "www.dvoriste.xyz") return redirect(res, 301, `https://dvoriste.xyz${path}${url.search}`);

    if (path === "/") return send(res, 200, HTML, home(uptime(db)));
    // Google Search Console verifies the dvoriste.xyz property with this file, so it stays at the root.
    if (path === "/googlef0e5859cf054b0fa.html") return send(res, 200, HTML, await readFile(join(ROOT, "static", path.slice(1))));
    if (path === "/robots.txt") return send(res, 200, "text/plain", "User-agent: *\nDisallow: /stroje\n");
    if (path.startsWith("/static/") && /^[\w.-]+$/.test(path.slice(8))) {
      const name = path.slice(8);
      const body = await readFile(join(ROOT, "static", name)).catch(() => null);
      if (body) return send(res, 200, TYPES[extname(name)] ?? "application/octet-stream", body, { "cache-control": "public, max-age=86400" });
      return send(res, 404, "text/plain; charset=utf-8", "Nenájdené");
    }
    if (path === "/stroje" || path.startsWith("/stroje/")) {
      const token = req.headers["cf-access-jwt-assertion"];
      const email = await accessEmail(typeof token === "string" ? token : undefined);
      if (email === null) return send(res, 403, "text/plain; charset=utf-8", "Treba sa prihlásiť cez dvoriste.xyz/stroje.", PRIVATE);
      if (path === "/stroje" || path === "/stroje/") return send(res, 200, HTML, stroje(uptime(db), email), PRIVATE);
      if (path === "/stroje/app.js") return send(res, 200, "text/javascript; charset=utf-8", appJs, PRIVATE);
      if (path === "/stroje/api") {
        try {
          return send(res, 200, "application/json", JSON.stringify({ machines: await machines(), at: Date.now() }), PRIVATE);
        } catch (e) {
          console.error("machines failed", e);
          return send(res, 502, "application/json", JSON.stringify({ error: "Prehľad na asuse neodpovedá." }), PRIVATE);
        }
      }
      return send(res, 404, "text/plain; charset=utf-8", "Nenájdené", PRIVATE);
    }
    // Everything else is an old songbook link: 308 keeps the method of a form sent from an old page.
    return redirect(res, req.method === "GET" || req.method === "HEAD" ? 301 : 308, `${SPEVNIK}${path}${url.search}`);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, "text/plain; charset=utf-8", "Chyba servera");
  }
}).listen(PORT, HOST, () => console.log(`dvoriste on http://${HOST}:${PORT}`));
