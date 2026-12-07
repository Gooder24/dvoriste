#!/usr/bin/env bun
// subory: which files are on which of Karchi's machines, for the "Súbory" section of dvoriste.xyz/stroje.
//
//   bun zber/subory.ts          scan all machines, write ~/.local/state/subory/subory.sqlite, copy it to hp
//
// Runs on asus (systemd user timer subory.timer, zber/README.md). Each machine lists its home (hp also /srv) with
// one `find` over ssh, at the lowest CPU and disk priority. Left out: hidden folders right in the home except ~/.work, and
// anywhere node_modules, .git, caches, build output (target), Python environments and the trash. A machine that does
// not answer (a sleeping x270) keeps its last scan, marked with its time.
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { key } from "../src/key.ts";

const STATE = process.env.SUBORY_STATE ?? join(homedir(), ".local/state/subory");
const DB = join(STATE, "subory.sqlite");
const TARGET = process.env.SUBORY_TARGET ?? "hp:dvoriste/data/subory.sqlite"; // "" = do not copy
const MACHINES: { name: string; ssh: string | null; extra: string[] }[] = (process.env.SUBORY_MACHINES ?? "asus,dell,e540,x270,hp")
  .split(",")
  .map((name) => ({ name, ssh: name === "asus" ? null : name, extra: name === "hp" ? ["/srv"] : [] }));

// Prints `type \t size \t mtime \t path \0` for every file and folder kept; paths in the home start with "~".
const script = (extra: string[]) => `
H="$HOME"
nice -n 19 ionice -c3 find "$H" ${extra.map((e) => `"${e}"`).join(" ")} -xdev \\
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

type Dir = { size: number; files: number; mtime: number };

async function scan(m: (typeof MACHINES)[number]) {
  const cmd = m.ssh ? ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=20", m.ssh, "sh", "-s"] : ["sh", "-s"];
  const p = Bun.spawn(cmd, { stdin: new TextEncoder().encode(script(m.extra)), stdout: "pipe", stderr: "pipe" });
  const timer = setTimeout(() => p.kill(), 20 * 60_000);
  const out = await new Response(p.stdout).text();
  const code = await p.exited;
  clearTimeout(timer);
  if (code !== 0 || !out) throw new Error(`${m.name}: ssh/find skončil kódom ${code} ${(await new Response(p.stderr).text()).slice(0, 200)}`);
  const files: { dir: string; name: string; size: number; mtime: number }[] = [];
  const dirs = new Map<string, Dir>();
  const roots: string[] = [];
  const future = Date.now() / 1000 + 86_400;
  for (const rec of out.split("\0")) {
    const [type, size, mtime, path] = rec.split("\t");
    if (!type || !path) continue;
    const t = Math.round(Number(mtime));
    if (type === "d") {
      if (!dirs.has(path)) dirs.set(path, { size: 0, files: 0, mtime: 0 });
      if (path === "~" || m.extra.includes(path)) roots.push(path);
      continue;
    }
    if (type !== "f") continue;
    const cut = path.lastIndexOf("/");
    const dir = path.slice(0, cut) || "/";
    files.push({ dir, name: path.slice(cut + 1), size: Number(size), mtime: t });
    // Size, count and newest change of every folder above the file.
    for (let d = dir; ; ) {
      const agg = dirs.get(d) ?? { size: 0, files: 0, mtime: 0 };
      agg.size += Number(size);
      agg.files++;
      if (t <= future) agg.mtime = Math.max(agg.mtime, t); // a file dated in the future would make the folder look new
      dirs.set(d, agg);
      if (d === "~" || m.extra.includes(d)) break;
      const i = d.lastIndexOf("/");
      if (i <= 0) break;
      d = d.slice(0, i);
    }
  }
  return { files, dirs, roots };
}

export function write(db: Database, machine: string, r: Awaited<ReturnType<typeof scan>>) {
  const dirIns = db.prepare("INSERT INTO dirs (machine, path, parent, name, key, pkey, size, files, mtime) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const fileIns = db.prepare("INSERT INTO files VALUES (?, ?, ?, ?, ?)");
  db.transaction(() => {
    const ids = new Map<string, number | bigint>();
    for (const [path, d] of r.dirs) {
      const root = r.roots.includes(path);
      const i = path.lastIndexOf("/");
      const parent = root ? "" : path.slice(0, i) || "/";
      const name = root ? path : path.slice(i + 1);
      ids.set(path, dirIns.run(machine, path, parent, name, key(name), key(path), d.size, d.files, d.mtime).lastInsertRowid);
    }
    for (const f of r.files) {
      const dir = ids.get(f.dir);
      if (dir !== undefined) fileIns.run(dir, f.name, key(f.name), f.size, f.mtime);
    }
    const top = r.roots.map((p) => r.dirs.get(p) ?? { size: 0, files: 0 });
    db.prepare("INSERT INTO scans VALUES (?, ?, ?, ?, 1, '')").run(
      machine, Date.now(), top.reduce((a, d) => a + d.files, 0), top.reduce((a, d) => a + d.size, 0),
    );
  })();
}

async function main() {
  mkdirSync(STATE, { recursive: true });
  const tmp = `${DB}.new`;
  rmSync(tmp, { force: true });
  const db = new Database(tmp);
  db.exec(SCHEMA);
  if (existsSync(DB)) db.exec(`ATTACH '${DB.replaceAll("'", "''")}' AS old`);
  const results = await Promise.allSettled(MACHINES.map((m) => scan(m)));
  const report: string[] = [];
  MACHINES.forEach((m, i) => {
    const r = results[i]!;
    if (r.status === "fulfilled") {
      write(db, m.name, r.value);
      report.push(`${m.name}: ${r.value.files.length} súborov`);
      return;
    }
    const error = (r.reason instanceof Error ? r.reason.message : String(r.reason)).slice(0, 300);
    report.push(`${m.name}: ${error}`);
    if (!existsSync(DB)) return;
    // The last scan of a machine that did not answer stays, with its time and today's error.
    db.transaction(() => {
      db.prepare(`INSERT INTO dirs (machine, path, parent, name, key, pkey, size, files, mtime)
                  SELECT machine, path, parent, name, key, pkey, size, files, mtime FROM old.dirs WHERE machine = ?`).run(m.name);
      db.prepare(`INSERT INTO files SELECT n.id, f.name, f.key, f.size, f.mtime FROM old.files f
                  JOIN old.dirs o ON o.id = f.dir JOIN dirs n ON n.machine = o.machine AND n.path = o.path
                  WHERE o.machine = ?`).run(m.name);
      db.prepare("INSERT INTO scans SELECT machine, at, files, size, 0, ? FROM old.scans WHERE machine = ?").run(error, m.name);
    })();
  });
  if (existsSync(DB)) db.exec("DETACH old");
  db.exec("ANALYZE");
  db.close();
  renameSync(tmp, DB);
  console.log(report.join("\n"));
  if (TARGET) {
    // rsync writes a temporary file and renames it, so the server never reads half a database.
    const r = Bun.spawnSync(["rsync", "-a", "--compress", DB, TARGET]);
    if (r.exitCode !== 0) throw new Error(`rsync na ${TARGET}: ${r.stderr.toString().slice(0, 200)}`);
  }
}

// Imported (by the tests) it only defines; run as `bun zber/subory.ts` it scans.
if (import.meta.main) await main();
