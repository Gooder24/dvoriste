#!/usr/bin/env node
// subory: which files are on which of Karchi's machines, for the "Súbory" section of dvoriste.xyz/stroje.
//
//   systemctl --user start subory    on Dell, scan all machines and publish ~/.local/state/subory/subory.sqlite
//
// Runs on dell (systemd user timer subory.timer, README.md), sending only the index to hp. Machines go one after
// another and every file is stored as it comes, because asus alone has over 700,000 files.
// Each machine lists its home (hp also /srv) with one `find` over ssh, at the lowest CPU and disk priority. Left out:
// hidden folders right in the home except ~/.work, the daily copies of Weft (70,000 files each), and anywhere
// node_modules, .git, caches, build output (target), Python environments and the trash. A machine that does not
// answer (a sleeping x270) keeps its last scan, marked with its time.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { key } from "../src/key.ts";

const STATE = process.env.SUBORY_STATE ?? join(homedir(), ".local/state/subory");
const DB = join(STATE, "subory.sqlite");
const TARGET = process.env.SUBORY_TARGET; // "" = do not copy
const LOCAL = process.env.SUBORY_LOCAL; // the machine this runs on, read without ssh
const MACHINES: { name: string; ssh: string | null; extra: string[] }[] = (process.env.SUBORY_MACHINES ?? "asus,dell,e540,x270,hp")
  .split(",")
  .map((name) => ({ name, ssh: name === LOCAL ? null : name, extra: name === "hp" ? ["/srv"] : [] }));

// Prints `type \t size \t mtime \t path \0` for every file and folder kept; paths in the home start with "~".
const script = (extra: string[]) => `
H="$HOME"
nice -n 19 ionice -c3 find "$H" ${extra.map((e) => `"${e}"`).join(" ")} -xdev \\
  -path "$H/zaloha/weft/*" -prune -o \\
  \\( -path "$H/.*" ! -path "$H/.work" ! -path "$H/.work/*" -prune \\) -o \\
  \\( -type d \\( -name node_modules -o -name .git -o -name .cache -o -name target -o -name .venv -o -name venv \\
     -o -name __pycache__ -o -name .Trash-1000 -o -name .pnpm-store \\) -prune \\) -o \\
  \\( -type f -o -type d \\) -printf '%y\\t%s\\t%T@\\t%p\\0' 2>/dev/null | sed -z "s|\\t$H|\\t~|"
`;

// The tables src/files.ts reads.
export const SCHEMA = `
    CREATE TABLE scans (machine TEXT PRIMARY KEY, at INTEGER, files INTEGER, size INTEGER, ok INTEGER, error TEXT);
    CREATE TABLE dirs (id INTEGER PRIMARY KEY, machine TEXT, path TEXT, parent TEXT, name TEXT, key TEXT, pkey TEXT,
                       size INTEGER, files INTEGER, mtime INTEGER);
    CREATE UNIQUE INDEX dirs_path ON dirs (machine, path);
    CREATE INDEX dirs_parent ON dirs (machine, parent);
    CREATE TABLE files (dir INTEGER, name TEXT, key TEXT, size INTEGER, mtime INTEGER);
    CREATE INDEX files_dir ON files (dir);
  `;

/** Runs `work` in one transaction; when it fails, nothing of it stays. */
async function transaction<T>(db: DatabaseSync, work: () => T | Promise<T>): Promise<T> {
  db.exec("BEGIN");
  try {
    const r = await work();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** What `find` prints, cut into its \0-ended records. */
async function* records(chunks: AsyncIterable<string>) {
  let rest = "";
  for await (const chunk of chunks) {
    const parts = (rest + chunk).split("\0");
    rest = parts.pop()!;
    yield* parts;
  }
  if (rest) yield rest;
}

/** Stores one machine's records; returns how many files there were. The caller holds the transaction. */
export async function write(db: DatabaseSync, machine: string, extra: string[], recs: AsyncIterable<string> | Iterable<string>) {
  const dirIns = db.prepare("INSERT INTO dirs (id, machine, path, parent, name, key, pkey, size, files, mtime) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const fileIns = db.prepare("INSERT INTO files VALUES (?, ?, ?, ?, ?)");
  let id = Number((db.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM dirs").get() as { id: number }).id);
  const dirs = new Map<string, { id: number; size: number; files: number; mtime: number }>();
  const dirOf = (path: string) => {
    let d = dirs.get(path);
    if (!d) dirs.set(path, (d = { id: ++id, size: 0, files: 0, mtime: 0 }));
    return d;
  };
  const roots: string[] = [];
  const future = Date.now() / 1000 + 86_400;
  let count = 0;
  for await (const rec of recs) {
    const [type, size, mtime, path] = rec.split("\t");
    if (!type || !path) continue;
    const t = Math.round(Number(mtime));
    if (type === "d") {
      dirOf(path);
      if (path === "~" || extra.includes(path)) roots.push(path);
      continue;
    }
    if (type !== "f") continue;
    const cut = path.lastIndexOf("/");
    const dir = path.slice(0, cut) || "/";
    const name = path.slice(cut + 1);
    fileIns.run(dirOf(dir).id, name, key(name), Number(size), t);
    count++;
    // Size, count and newest change of every folder above the file.
    for (let d = dir; ; ) {
      const agg = dirOf(d);
      agg.size += Number(size);
      agg.files++;
      if (t <= future) agg.mtime = Math.max(agg.mtime, t); // a file dated in the future would make the folder look new
      if (d === "~" || extra.includes(d)) break;
      const i = d.lastIndexOf("/");
      if (i <= 0) break;
      d = d.slice(0, i);
    }
  }
  for (const [path, d] of dirs) {
    const root = roots.includes(path);
    const i = path.lastIndexOf("/");
    const parent = root ? "" : path.slice(0, i) || "/";
    const name = root ? path : path.slice(i + 1);
    dirIns.run(d.id, machine, path, parent, name, key(name), key(path), d.size, d.files, d.mtime);
  }
  const top = roots.map((p) => dirs.get(p)!);
  db.prepare("INSERT INTO scans VALUES (?, ?, ?, ?, 1, '')").run(
    machine, Date.now(), top.reduce((a, d) => a + d.files, 0), top.reduce((a, d) => a + d.size, 0),
  );
  return count;
}

async function scan(db: DatabaseSync, m: (typeof MACHINES)[number]) {
  const [cmd, ...args] = m.ssh ? ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=20", m.ssh, "sh", "-s"] : ["sh", "-s"];
  const p = spawn(cmd!, args, { stdio: ["pipe", "pipe", "pipe"], timeout: 20 * 60_000 });
  const ended = new Promise<number | null>((done) => {
    p.on("error", () => done(null));
    p.on("close", done);
  });
  let err = "";
  p.stderr.setEncoding("utf8").on("data", (s: string) => (err += s));
  p.stdin.on("error", () => {}); // ssh that ended early; its exit code says why
  p.stdin.end(script(m.extra));
  return transaction(db, async () => {
    const count = await write(db, m.name, m.extra, records(p.stdout.setEncoding("utf8")));
    const code = await ended;
    if (code !== 0 || !count) throw new Error(`${m.name}: ssh/find skončil kódom ${code} ${err.slice(0, 200)}`);
    return count;
  });
}

async function main() {
  if (!LOCAL || TARGET === undefined) throw new Error("Run systemctl --user start subory on Dell (SUBORY_LOCAL and SUBORY_TARGET required)");
  process.umask(0o077);
  mkdirSync(STATE, { recursive: true, mode: 0o700 });
  const tmp = `${DB}.new`;
  rmSync(tmp, { force: true });
  const db = new DatabaseSync(tmp);
  db.exec("PRAGMA journal_mode = MEMORY; PRAGMA synchronous = OFF"); // a new file each time; a crash leaves the old one
  db.exec(SCHEMA);
  if (existsSync(DB)) db.exec(`ATTACH '${DB.replaceAll("'", "''")}' AS old`);
  const report: string[] = [];
  for (const m of MACHINES) {
    try {
      report.push(`${m.name}: ${await scan(db, m)} súborov`);
      continue;
    } catch (e) {
      const error = (e instanceof Error ? e.message : String(e)).slice(0, 300);
      report.push(`${m.name}: ${error}`);
      if (!existsSync(DB)) continue;
      // The last scan of a machine that did not answer stays, with its time and today's error.
      await transaction(db, () => {
        db.prepare(`INSERT INTO dirs (machine, path, parent, name, key, pkey, size, files, mtime)
                    SELECT machine, path, parent, name, key, pkey, size, files, mtime FROM old.dirs WHERE machine = ?`).run(m.name);
        db.prepare(`INSERT INTO files SELECT n.id, f.name, f.key, f.size, f.mtime FROM old.files f
                    JOIN old.dirs o ON o.id = f.dir JOIN dirs n ON n.machine = o.machine AND n.path = o.path
                    WHERE o.machine = ?`).run(m.name);
        db.prepare("INSERT INTO scans SELECT machine, at, files, size, 0, ? FROM old.scans WHERE machine = ?").run(error, m.name);
      });
    }
  }
  if (existsSync(DB)) db.exec("DETACH old");
  db.exec("ANALYZE");
  db.close();
  renameSync(tmp, DB);
  console.log(report.join("\n"));
  if (TARGET) {
    // rsync writes a temporary file and renames it, so the server never reads half a database.
    const r = spawnSync("rsync", ["-a", "--chmod=F600", "--timeout=300", "-e", "ssh -o BatchMode=yes -o ConnectTimeout=20", DB, TARGET],
      { encoding: "utf8", timeout: 10 * 60_000 });
    if (r.status !== 0) throw new Error(`rsync do ${TARGET}: ${r.error?.message ?? r.stderr.slice(0, 200)}`);
  }
}

// Imported (by the tests) it only defines; run as `node zber/subory.ts` it scans.
if (import.meta.main) await main();
