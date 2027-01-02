// Karchi's websites and their uptime: one check per site every minute, kept 90 days in SQLite.
import { mkdirSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const SITES = [
  // The songbook shares dvoriste.xyz with this page, which has its root, so the songbook starts at /index.php.
  { id: "spevnik", name: "Spevník", url: "https://dvoriste.xyz/index.php", about: "piesne s akordmi a spevníky", en: "songs with chords and songbooks", open: true },
  { id: "partsheet", name: "Partsheet", url: "https://partsheet.dvoriste.xyz/", about: "duchovné piesne zboru: texty, akordy, noty", en: "spiritual songs of the choir: lyrics, chords, sheet music", open: true },
  { id: "parodie", name: "Paródie", url: "https://parodie.dvoriste.xyz/", about: "spevník paródií", en: "songbook of parodies", open: true },
  { id: "general", name: "General", url: "https://general.dvoriste.xyz/", about: "bežné piesne: slovenské, české, anglické, ľudovky", en: "everyday songs: Slovak, Czech, English, folk", open: true },
  { id: "rozvrh", name: "Rozvrh", url: "https://rozvrh.dvoriste.xyz/", about: "zvonenie a rozvrhy hodín škôl na Slovensku", en: "school bells and timetables in Slovakia", open: true },
  { id: "typegg-skoly", name: "TypeGG pre školy", url: "https://typegg.dvoriste.xyz/", about: "ukážka: cvičenia z učebnice písania v štýle TypeGG", en: "demo: typing textbook exercises in the style of TypeGG", open: true },
  { id: "oata", name: "OATA písanie", url: "https://oata.dvoriste.xyz/", about: "ukážka pre učiteľky OATA: cvičenia z ADK, účet žiačky a učiteľky", en: "demo for the teachers of OATA: exercises from ADK, a student's and a teacher's account", open: true },
  { id: "zeleznice", name: "Železnice sveta", url: "https://zeleznice.dvoriste.xyz/", about: "koľko tratí má svet, komu patria a čo keby slovenské prevzala firma", en: "the world's railways: how many, whose, and what if a company took over the Slovak ones", open: true },
  { id: "langwhy", name: "langwhy", url: "https://langwhy.dev/", about: "prečo existuje každý programovací jazyk", en: "why every programming language exists", open: true },
  { id: "spotrex", name: "SPOTREX demo", url: "https://spotrex.dvoriste.xyz/", about: "rozúčtovanie nanečisto (eSYST)", en: "cost allocation to try out (eSYST)", open: false },
  { id: "esyst-social", name: "eSYST social", url: "https://esyst-social.dvoriste.xyz/", about: "príspevky eSYST na sociálne siete", en: "eSYST posts for social media", open: false },
  { id: "rerun", name: "Rerun", url: "https://rerun.dvoriste.xyz/", about: "Weft a Prehľad dvora", en: "Weft and the yard overview", open: false },
  { id: "streak", name: "Streak", url: "https://streak.dvoriste.xyz/", about: "streaky a denné zápisy dvoch ľudí", en: "streaks and daily entries of two people", open: false },
  { id: "weft", name: "Weft", url: "https://weft.dvoriste.xyz/", about: "všetky chaty v jednom okne", en: "all chats in one window", open: true },
] as const;

export type Site = (typeof SITES)[number];
export type SiteId = Site["id"];

const DAY = 86_400;
const KEEP_DAYS = 90;

export function openDb(path: string) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA cache_size = -1000; PRAGMA journal_size_limit = 1048576");
  db.exec("CREATE TABLE IF NOT EXISTS checks (site TEXT NOT NULL, ts INTEGER NOT NULL, ok INTEGER NOT NULL, ms INTEGER, code INTEGER)");
  db.exec("CREATE INDEX IF NOT EXISTS checks_site_ts ON checks (site, ts)");
  return db;
}

// Up = the site answered with a page or a redirect. A redirect counts: Rerun answers with the Cloudflare
// Access login, which is what a visitor gets too. A 404 or any error is down.
// Uses node:http/https instead of fetch() so undici (~8 MB) is never loaded.
function probe(url: string): Promise<{ ok: boolean; code: number; ms: number | null }> {
  const t0 = performance.now();
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: { ok: boolean; code: number; ms: number | null }) => {
      if (done) return;
      done = true;
      resolve(r);
    };
    try {
      const u = new URL(url);
      const req = (u.protocol === "http:" ? httpRequest : httpsRequest)(
        u,
        { method: "GET", signal: AbortSignal.timeout(15_000), headers: { "user-agent": "dvoriste-uptime", "accept-encoding": "identity", connection: "close" } },
        (res) => {
          const code = res.statusCode ?? 0;
          res.destroy();
          finish({ ok: code > 0 && code < 400, code, ms: Math.round(performance.now() - t0) });
        },
      );
      req.on("error", () => finish({ ok: false, code: 0, ms: null }));
      req.end();
    } catch {
      finish({ ok: false, code: 0, ms: null });
    }
  });
}

export async function checkAll(db: DatabaseSync) {
  // 4 concurrent probes instead of 13 at once keeps peak TLS buffers low on hp's 1.9 GB RAM.
  const results: { site: SiteId; ts: number; ok: boolean; code: number; ms: number | null }[] = new Array(SITES.length);
  let next = 0;
  const worker = async () => {
    while (next < SITES.length) {
      const i = next++;
      const s = SITES[i]!;
      const r = await probe(s.url);
      results[i] = { site: s.id, ts: Math.floor(Date.now() / 1000), ...r };
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, SITES.length) }, worker));
  const nowTs = Math.floor(Date.now() / 1000);
  const insert = db.prepare("INSERT INTO checks (site, ts, ok, ms, code) VALUES (?, ?, ?, ?, ?)");
  db.exec("BEGIN");
  try {
    for (const r of results) insert.run(r.site, r.ts, r.ok ? 1 : 0, r.ms, r.code);
    db.prepare("DELETE FROM checks WHERE ts < ?").run(nowTs - KEEP_DAYS * DAY);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export type Uptime = {
  id: SiteId;
  up: boolean | null; // last check, null before the first one
  ms: number | null;
  checked: number | null;
  pct30: number | null; // share of checks up in the last 30 days
  days: (number | null)[]; // last 30 days, oldest first: share up that day, null = no checks
};

// The first check of each site (90 days kept), so a page can say how long it has really measured.
export function firstChecks(db: DatabaseSync): Map<string, number> {
  const rows = db.prepare("SELECT site, MIN(ts) AS ts FROM checks GROUP BY site").all() as { site: string; ts: number }[];
  return new Map(rows.map((r) => [r.site, r.ts]));
}

// The 30 bars are calendar days in the machine's time zone (hp: Europe/Bratislava), computed by SQLite's
// localtime so days across a daylight-saving change still start at midnight. Returns the local dates oldest
// first and the Unix time of the first one's midnight.
export function windowStart(db: DatabaseSync) {
  const r = db
    .prepare("SELECT date('now', 'localtime', '-29 days') AS first, CAST(strftime('%s', date('now', 'localtime', '-29 days'), 'utc') AS INTEGER) AS from_ts")
    .get() as { first: string; from_ts: number };
  const [y, m, d] = r.first.split("-").map(Number) as [number, number, number];
  const dates = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10));
  return { dates, from: r.from_ts };
}

type DayRow = { site: string; day: string; up: number; n: number };
type LastRow = { site: string; ts: number; ok: number; ms: number | null };

export function uptime(db: DatabaseSync): Uptime[] {
  const { dates, from } = windowStart(db);
  const perDay = db
    .prepare("SELECT site, date(ts, 'unixepoch', 'localtime') AS day, SUM(ok) AS up, COUNT(*) AS n FROM checks WHERE ts >= ? GROUP BY site, day")
    .all(from) as DayRow[];
  const last = db
    .prepare("SELECT c.site, c.ts, c.ok, c.ms FROM checks c JOIN (SELECT site, MAX(ts) AS ts FROM checks GROUP BY site) m ON m.site = c.site AND m.ts = c.ts")
    .all() as LastRow[];
  return SITES.map((s) => {
    const rows = perDay.filter((r) => r.site === s.id);
    const days = dates.map((day) => {
      const r = rows.find((x) => x.day === day);
      return r ? r.up / r.n : null;
    });
    const n = rows.reduce((a, r) => a + r.n, 0);
    const l = last.find((r) => r.site === s.id);
    return {
      id: s.id,
      up: l ? l.ok === 1 : null,
      ms: l?.ms ?? null,
      checked: l?.ts ?? null,
      pct30: n ? rows.reduce((a, r) => a + r.up, 0) / n : null,
      days,
    };
  });
}
