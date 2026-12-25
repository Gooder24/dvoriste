// Stands on the original ports while e540 serves the websites. Reading goes through; saving is refused, because
// this is a copy and hp would not get the change back.
//   node front.ts 8088 8090 …
import http from "node:http";
import { SHIFT } from "./units.ts";

const READ = new Set(["GET", "HEAD", "OPTIONS"]);

function refuse(res: http.ServerResponse, title: string, text: string) {
  if (res.headersSent) return void res.destroy();
  res.writeHead(503, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "120" });
  res.end(`<!doctype html><html lang="sk"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${title}</title><style>:root{color-scheme:light dark}body{font:18px/1.5 system-ui;max-width:32rem;margin:15vh auto;padding:0 16px}</style>
<h1>${title}</h1><p>${text}</p></html>`);
}

for (const port of process.argv.slice(2).map(Number)) {
  http
    .createServer((req, res) => {
      if (!READ.has(req.method ?? "")) {
        req.resume();
        return refuse(res, "Teraz sa nedá ukladať", "Hlavný server má výpadok a beží záložný. Čítať môžeš ďalej, uložiť zmenu skús neskôr.");
      }
      const up = http.request(
        { host: "127.0.0.1", port: port + SHIFT, method: req.method, path: req.url, headers: req.headers },
        (r) => {
          res.writeHead(r.statusCode ?? 502, r.headers);
          r.pipe(res);
          r.on("error", () => res.destroy());
        },
      );
      up.on("error", () => refuse(res, "Stránka má výpadok", "Hlavný server nebeží a táto stránka nie je na záložnom. Skús to neskôr."));
      res.on("close", () => up.destroy());
      req.pipe(up);
    })
    .listen(port, "127.0.0.1");
}
