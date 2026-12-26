// Karchi's public repositories from GitHub for the home page: fetched at start and then every hour, kept in
// data/repos.json so a restart without GitHub still shows them. Forks, archived repos and the profile README are left out.
import { readFileSync, writeFileSync } from "node:fs";
import { get as httpGet } from "node:http";
import { get as httpsGet } from "node:https";
import { join } from "node:path";

export type Repo = { name: string; about: string; lang: string | null; stars: number; pushed: string; site: string | null };

// Slovak descriptions; a repo missing here shows its English one from GitHub.
const ABOUT: Record<string, string> = {
  weft: "jedna schránka pre EduPage, Messenger, Instagram, Discord, WhatsApp a mail",
  dvoriste: "táto stránka: moje weby, ich dostupnosť a zaťaženie mojich strojov",
  "karchi-os-headless-debian": "Debian 13 pre staré notebooky, na ktorých dňom aj nocou bežia AI agenti",
  rozvrh: "zvonenie a rozvrhy hodín škôl na Slovensku: web, API a MCP",
  "matrix-microsoft": "Outlook a Teams vo Wefte cez Microsoft Graph",
  "matrix-gmail": "Gmail vo Wefte: posielanie, jednorazové kódy, import celej pošty",
  "matrix-edupage": "most medzi Matrixom a EduPage",
  "matrix-matrix": "most na môj účet na inom Matrix serveri",
  napady: "nápady na projekty aj s prieskumom, voľne na prevzatie",
  wristlogic: "spánok a HRV z hodiniek Garmin, len lokálne",
  "kalendarix-edupage": "rozvrh z EduPage v Kalendarixe: synchronizácia, JSON API a ICS",
  "laptop-server": "starý notebook ako server: veko nič nerobí, nikdy nespí",
  "reboot-when-idle": "reštart po aktualizácii, len keď nepracuje žiadny AI agent",
  kalendarix: "lokálny kalendár pre dlaždicové Wayland plochy, Tauri appka",
  "t3-time": "koľko tvojho času zaberie každé vlákno v T3 Code",
  "Karchi-skills.md": "skills a pravidlá pre moje AI agenty",
};
const HIDDEN = new Set(["Gooder24"]);

type GhRepo = {
  name: string; description: string | null; language: string | null; stargazers_count: number;
  pushed_at: string | null; homepage: string | null; fork: boolean; archived: boolean; private: boolean;
};

export function makeRepos(dataDir: string) {
  const file = join(dataDir, "repos.json");
  let repos: Repo[] = [];
  let fetchedAt = 0;
  try {
    const saved: unknown = JSON.parse(readFileSync(file, "utf8"));
    const str = (v: unknown) => typeof v === "string";
    const ok = (r: Partial<Repo> | null) =>
      !!r && str(r.name) && str(r.about) && str(r.pushed) && typeof r.stars === "number" &&
      (r.lang === null || str(r.lang)) && (r.site === null || str(r.site));
    if (Array.isArray(saved)) repos = saved.filter(ok) as Repo[];
  } catch {}

  const REDIRECTS = new Set([301, 302, 303, 307, 308]);

  function fetchJson(url: string, redirects = 3, signal?: AbortSignal): Promise<unknown> {
    const sig = signal ?? AbortSignal.timeout(15_000);
    return new Promise((resolve, reject) => {
      let settled = false;
      const ok = (v: unknown) => {
        if (settled) return;
        settled = true;
        resolve(v);
      };
      const fail = (e: unknown) => {
        if (settled) return;
        settled = true;
        reject(e);
      };
      let u: URL;
      try {
        u = new URL(url);
      } catch (e) {
        return fail(e);
      }
      const req = (u.protocol === "http:" ? httpGet : httpsGet)(
        u,
        {
          signal: sig,
          headers: { accept: "application/vnd.github+json", "accept-encoding": "identity", "user-agent": "dvoriste.xyz", connection: "close" },
        },
        (res) => {
          const code = res.statusCode ?? 0;
          if (REDIRECTS.has(code) && res.headers.location && redirects > 0) {
            res.resume();
            let next: string;
            try {
              next = new URL(res.headers.location, u).href;
            } catch (e) {
              return fail(e);
            }
            fetchJson(next, redirects - 1, sig).then(ok, fail);
            return;
          }
          let body = "";
          res.setEncoding("utf8");
          res.on("data", (c: string) => (body += c));
          res.on("error", fail);
          res.on("aborted", () => fail(new Error("GitHub response aborted")));
          res.on("close", () => {
            if (!res.complete) fail(new Error("GitHub response truncated"));
          });
          res.on("end", () => {
            if (code < 200 || code >= 300) return fail(new Error(`GitHub ${code}`));
            try {
              ok(JSON.parse(body));
            } catch (e) {
              fail(e);
            }
          });
        },
      );
      req.on("error", fail);
    });
  }

  async function refresh() {
    try {
      const list = (await fetchJson("https://api.github.com/users/Gooder24/repos?per_page=100&type=owner&sort=pushed")) as GhRepo[];
      const next = list
        .filter((r) => !r.fork && !r.archived && !r.private && !HIDDEN.has(r.name))
        .map((r) => ({
          name: r.name,
          about: ABOUT[r.name] ?? r.description ?? "",
          lang: r.language,
          stars: r.stargazers_count,
          pushed: r.pushed_at ?? "",
          site: !r.homepage ? null : /^https?:\/\//i.test(r.homepage) ? r.homepage : `https://${r.homepage}`,
        }))
        .sort((a, b) => b.pushed.localeCompare(a.pushed));
      if (!next.length) throw new Error("GitHub returned no repositories");
      repos = next;
      fetchedAt = Date.now();
      writeFileSync(file, JSON.stringify(repos));
    } catch (e) {
      console.error("repos refresh failed", e);
    }
  }
  // Every hour; while the last try failed, every minute.
  void refresh();
  setInterval(() => {
    if (Date.now() - fetchedAt >= 3_600_000) void refresh();
  }, 60_000);
  return () => repos;
}
