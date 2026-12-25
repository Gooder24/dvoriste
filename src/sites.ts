// Karchi's websites and their uptime: one check per site every minute, kept 90 days in SQLite.
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const SITES = [
  // The songbook shares dvoriste.xyz with this page, which has its root, so the songbook starts at /index.php.
  { id: "spevnik", name: "Spevník", url: "https://dvoriste.xyz/index.php", about: "piesne s akordmi a spevníky", open: true },
  { id: "partsheet", name: "Partsheet", url: "https://partsheet.dvoriste.xyz/", about: "duchovné piesne zboru: texty, akordy, noty", open: true },
  { id: "parodie", name: "Paródie", url: "https://parodie.dvoriste.xyz/", about: "spevník paródií", open: true },
  { id: "general", name: "General", url: "https://general.dvoriste.xyz/", about: "bežné piesne: slovenské, české, anglické, ľudovky", open: true },
  { id: "rozvrh", name: "Rozvrh", url: "https://rozvrh.dvoriste.xyz/", about: "zvonenie a rozvrhy hodín škôl na Slovensku", open: true },
  { id: "typegg", name: "Rebríček TypeGG", url: "https://dvoriste.xyz/typegg/", about: "školský rebríček v písaní na klávesnici", open: true },
  { id: "typegg-skoly", name: "TypeGG pre školy", url: "https://typegg.dvoriste.xyz/", about: "ukážka: cvičenia z učebnice písania v štýle TypeGG", open: true },
  { id: "oata", name: "OATA písanie", url: "https://oata.dvoriste.xyz/", about: "ukážka pre učiteľky OATA: cvičenia z ADK, účet žiačky a učiteľky", open: true },
  { id: "langwhy", name: "langwhy", url: "https://langwhy.dev/", about: "prečo existuje každý programovací jazyk", open: true },
  { id: "spotrex", name: "SPOTREX demo", url: "https://spotrex.dvoriste.xyz/", about: "rozúčtovanie nanečisto (eSYST)", open: false },
  { id: "esyst-social", name: "eSYST social", url: "https://esyst-social.dvoriste.xyz/", about: "príspevky eSYST na sociálne siete", open: false },
  { id: "rerun", name: "Rerun", url: "https://rerun.dvoriste.xyz/", about: "Weft a Prehľad dvora", open: false },
  { id: "streak", name: "Streak", url: "https://streak.dvoriste.xyz/", about: "streaky a denné zápisy dvoch ľudí", open: false },
  { id: "weft", name: "Weft", url: "https://weft.dvoriste.xyz/", about: "všetky chaty v jednom okne", open: true },
] as const;

export type Site = (typeof SITES)[number];
export type SiteId = Site["id"];

const DAY = 86_400;
const KEEP_DAYS = 90;

export function openDb(path: string) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("CREATE TABLE IF NOT EXISTS checks (site TEXT NOT NULL, ts INTEGER NOT NULL, ok INTEGER NOT NULL, ms INTEGER, code INTEGER)");
  db.exec("CREATE INDEX IF NOT EXISTS checks_site_ts ON checks (site, ts)");
  return db;
}

// Up = the site answered with a page or a redirect. A redirect counts: Rerun answers with the Cloudflare
// Access login, which is what a visitor gets too. A 404 or any error is down.
async function probe(url: string) {
  const t0 = performance.now();
  try {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { "user-agent": "dvoriste-uptime" } });
    await res.body?.cancel();
    return { ok: res.status < 400, code: res.status, ms: Math.round(performance.now() - t0) };
  } catch {
    return { ok: false, code: 0, ms: null };
  }
}

export async function checkAll(db: DatabaseSync) {
  const ts = Math.floor(Date.now() / 1000);
  const results = await Promise.all(SITES.map(async (s) => ({ site: s.id, ...(await probe(s.url)) })));
  const insert = db.prepare("INSERT INTO checks (site, ts, ok, ms, code) VALUES (?, ?, ?, ?, ?)");
  db.exec("BEGIN");
  try {
    for (const r of results) insert.run(r.site, ts, r.ok ? 1 : 0, r.ms, r.code);
    db.prepare("DELETE FROM checks WHERE ts < ?").run(ts - KEEP_DAYS * DAY);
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
