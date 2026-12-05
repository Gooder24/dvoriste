// Karchi's websites and their uptime: one check per site every minute, kept 90 days in SQLite.
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const SITES = [
  // The songbook shares dvoriste.xyz with this page, which has its root, so the songbook starts at /index.php.
  { id: "spevnik", name: "Spevník", url: "https://dvoriste.xyz/index.php", about: "piesne s akordmi, spevníky a import", open: true },
  { id: "partsheet", name: "Partsheet", url: "https://partsheet.dvoriste.xyz/", about: "duchovné piesne zboru: texty, akordy, noty", open: true },
  { id: "parodie", name: "Paródie", url: "https://parodie.dvoriste.xyz/", about: "spevník paródií", open: true },
  { id: "rozvrh", name: "Rozvrh", url: "https://rozvrh.dvoriste.xyz/", about: "zvonenie a rozvrhy hodín škôl na Slovensku", open: true },
  { id: "langwhy", name: "langwhy", url: "https://langwhy.dev/", about: "prečo existuje každý programovací jazyk", open: true },
  { id: "beta", name: "Spevník beta", url: "https://beta.dvoriste.xyz/", about: "nové funkcie spevníka na skúšku", open: true },
  { id: "import", name: "Import piesní", url: "https://import.dvoriste.xyz/", about: "piesne z nahrávky, textu a PDF", open: true },
  { id: "spotrex", name: "SPOTREX demo", url: "https://spotrex.dvoriste.xyz/", about: "rozúčtovanie nanečisto (eSYST)", open: false },
  { id: "esyst-social", name: "eSYST social", url: "https://esyst-social.dvoriste.xyz/", about: "príspevky eSYST na sociálne siete", open: false },
  { id: "rerun", name: "Rerun", url: "https://rerun.dvoriste.xyz/", about: "Weft a Prehľad dvora", open: false },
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

// Start of the 30 bars: local midnight 29 days ago, so "today" on the page is the day here in Slovakia.
export function windowStart() {
  const offset = -new Date().getTimezoneOffset() * 60;
  return { offset, today: Math.floor((Date.now() / 1000 + offset) / DAY), from: (Math.floor((Date.now() / 1000 + offset) / DAY) - 29) * DAY - offset };
}

type DayRow = { site: string; day: number; up: number; n: number };
type LastRow = { site: string; ts: number; ok: number; ms: number | null };

export function uptime(db: DatabaseSync): Uptime[] {
  const { offset, today, from } = windowStart();
  const perDay = db
    .prepare("SELECT site, CAST((ts + ?) / 86400 AS INTEGER) AS day, SUM(ok) AS up, COUNT(*) AS n FROM checks WHERE ts >= ? GROUP BY site, day")
    .all(offset, from) as DayRow[];
  const last = db
    .prepare("SELECT c.site, c.ts, c.ok, c.ms FROM checks c JOIN (SELECT site, MAX(ts) AS ts FROM checks GROUP BY site) m ON m.site = c.site AND m.ts = c.ts")
    .all() as LastRow[];
  return SITES.map((s) => {
    const rows = perDay.filter((r) => r.site === s.id);
    const days = Array.from({ length: 30 }, (_, i) => {
      const r = rows.find((x) => x.day === today - 29 + i);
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
