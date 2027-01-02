#!/usr/bin/env node
// disky: what fills the disks of Karchi's machines, for dvoriste.xyz/stroje/disky.
//
//   systemctl --user start disky     on Dell, measure all machines and publish ~/.local/state/subory/disky.sqlite
//
// Every machine runs `du` over its whole local disks (system and hidden folders included, external disks not) at the
// lowest CPU and disk priority and prints only folders and files of 1 MB and more, in bytes on the disk, so the list
// stays small for hp. All machines are measured at once: each reads its own disk. Root rights come from `sudo -n`;
// x270 has none, so what its user cannot read stays in `hidden`. E540 also has Windows, mounted read-only for the
// moment. A machine that does not answer keeps its last list, marked with its time.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { key } from "../src/key.ts";
import { OTHER, RULES, SYSTEM } from "./casti.ts";

const STATE = process.env.DISKY_STATE ?? join(homedir(), ".local/state/subory");
const DB = join(STATE, "disky.sqlite");
const TARGET = process.env.DISKY_TARGET; // "" = do not copy
const LOCAL = process.env.DISKY_LOCAL; // the machine this runs on, read without ssh
const MACHINES = (process.env.DISKY_MACHINES ?? "asus,dell,e540,x270,hp").split(",");
const WINDOWS: Record<string, string> = { e540: "/dev/sda4" };

// Prints \0-ended records: H home; P source type size used target; N bytes mtime d|f path.
const script = (windows = "") => `
set -u
S=; sudo -n true 2>/dev/null && S="sudo -n"
printf 'H\\t%s\\0' "$HOME"
T=$(mktemp -d); M=
done_() { [ -z "$M" ] || { $S umount "$M" && rmdir "$M"; }; rm -rf "$T"; }
trap done_ EXIT
parts() { df -l -B1 --output=source,fstype,size,used,target -x tmpfs -x devtmpfs -x efivarfs -x overlay -x squashfs "$@" 2>/dev/null | tail -n +2; }
list() { $S nice -n 19 ionice -c3 du -xa0 -B1 -t 1M "$1" 2>/dev/null | $S perl -0ne 'chomp; my ($s, $p) = split /\\t/, $_, 2; my @t = lstat $p; printf "N\\t%s\\t%s\\t%s\\t%s\\0", $s, $t[9] // 0, -d _ ? "d" : "f", $p'; }
parts | grep -Ev ' /(media|mnt|run)/' > "$T/parts"
W="${windows}"
if [ -n "$W" ] && [ -n "$S" ]; then
  M=$(mktemp -d)
  $S mount -t ntfs3 -o ro,nosuid,nodev,noexec "$W" "$M" 2>/dev/null || $S mount -t ntfs-3g -o ro,norecover "$W" "$M" 2>/dev/null || { rmdir "$M"; M=; }
fi
n=0
while read -r src type size used target; do
  printf 'P\\t%s\\t%s\\t%s\\t%s\\t%s\\0' "$src" "$type" "$size" "$used" "$target"
  n=$((n + 1)); list "$target" > "$T/$n" &
done < "$T/parts"
if [ -n "$M" ]; then
  parts "$M" | while read -r src type size used target; do printf 'P\\t%s\\t%s\\t%s\\t%s\\tWindows\\0' "$src" "$type" "$size" "$used"; done
  list "$M" | M="$M" perl -0pe 's|^((?:[^\\t]*\\t){4})\\Q$ENV{M}\\E|$1Windows|' > "$T/win" &
fi
wait
cat "$T"/[0-9]* "$T"/win 2>/dev/null
printf 'E\\0'
`;

// The tables src/disks.ts reads; `key` is the whole path without accents, for the search. `hidden` is what the file system counts as used but the list does not hold, `twice`
// what the list holds over that (copies that share their blocks); the sizes of `parts` and `cats` are bytes.
export const SCHEMA = `
    CREATE TABLE scans (machine TEXT PRIMARY KEY, at INTEGER, ok INTEGER, error TEXT, parts TEXT, cats TEXT, hidden INTEGER, twice INTEGER);
    CREATE TABLE nodes (machine TEXT, path TEXT, parent TEXT, name TEXT, key TEXT, size INTEGER, dir INTEGER, mtime INTEGER);
    CREATE INDEX nodes_path ON nodes (machine, path);
    CREATE INDEX nodes_parent ON nodes (machine, parent, size);
    CREATE INDEX nodes_files ON nodes (machine, size) WHERE dir = 0;
  `;

export type Part = { path: string; size: number; used: number };
export type Cat = { name: string; size: number; paths: string[] };
type Node = { size: number; dir: boolean; mtime: number };

const parentOf = (p: string) => {
  if (p === "/" || p === "Windows") return "";
  const i = p.lastIndexOf("/");
  return i > 0 ? p.slice(0, i) : "/";
};

/** The records of one machine as one tree: mounted disks are added to the folders above them, the home is "~". */
export function tree(recs: Iterable<string>) {
  let home = "";
  let ended = false;
  const fs = new Map<string, Part & { listed: number }>(); // one per device; btrfs mounts one device many times
  const mounts: { target: string; source: string }[] = [];
  const nodes = new Map<string, Node>();
  for (const rec of recs) {
    const f = rec.split("\t");
    if (f[0] === "H") home = f[1]!;
    else if (f[0] === "E") ended = true;
    else if (f[0] === "P") {
      const [, source, , size, used] = f as [string, string, string, string, string];
      const target = f.slice(5).join("\t");
      mounts.push({ target, source });
      if (!fs.has(source)) fs.set(source, { path: target, size: Number(size), used: Number(used), listed: 0 });
    } else if (f[0] === "N") nodes.set(f.slice(4).join("\t"), { size: Number(f[1]), mtime: Math.round(Number(f[2])), dir: f[3] === "d" });
  }
  if (!ended || !mounts.length) throw new Error("výpis disku prišiel neúplný");
  for (const m of mounts) fs.get(m.source)!.listed += nodes.get(m.target)?.size ?? 0;
  // The deepest mounts first, so each size climbs to the top once.
  for (const m of mounts.sort((a, b) => b.target.length - a.target.length)) {
    const size = nodes.get(m.target)?.size ?? 0;
    for (let p = parentOf(m.target); p; p = parentOf(p)) {
      const n = nodes.get(p);
      if (n) n.size += size;
      else nodes.set(p, { size, dir: true, mtime: 0 });
    }
  }
  const short = (p: string) => (home && (p === home || p.startsWith(`${home}/`)) ? `~${p.slice(home.length)}` : p);
  const out = new Map<string, Node & { parent: string; name: string }>();
  for (const [p, n] of nodes) {
    if (n.size > 0) out.set(short(p), { ...n, parent: short(parentOf(p)), name: p === "/" || p === "Windows" ? p : p.slice(p.lastIndexOf("/") + 1) });
  }
  const parts = [...fs.values()];
  // Windows keeps part of itself in compressed system files that Linux cannot size: take what its disk says.
  const win = parts.find((p) => p.path === "Windows");
  const root = out.get("Windows");
  if (win && root) root.size = Math.max(root.size, win.used);
  return {
    nodes: out,
    parts: parts.map(({ path, size, used }): Part => ({ path, size, used })),
    hidden: parts.filter((p) => p.path !== "Windows").reduce((a, p) => a + Math.max(0, p.used - p.listed), 0),
    twice: parts.reduce((a, p) => a + Math.max(0, p.listed - p.used), 0),
  };
}

/** Splits the tree into parts with plain names (zber/casti.ts): a folder belongs to its nearest named folder above. */
export function categories(nodes: ReturnType<typeof tree>["nodes"]): Cat[] {
  const named = new Map<string, string>();
  for (const path of nodes.keys()) {
    const rule = path === "/" ? SYSTEM : path === "~" ? OTHER : RULES.find(([, re]) => re.test(path))?.[0];
    if (rule) named.set(path, rule);
  }
  const cats = new Map<string, Cat>();
  const cat = (name: string) => cats.get(name) ?? cats.set(name, { name, size: 0, paths: [] }).get(name)!;
  for (const [path, name] of named) {
    const { size } = nodes.get(path)!;
    cat(name).size += size;
    let up = nodes.get(path)!.parent;
    while (up && !named.has(up)) up = nodes.get(up)?.parent ?? "";
    if (up) cat(named.get(up)!).size -= size;
    if (!up || named.get(up) !== name) cat(name).paths.push(path);
  }
  return [...cats.values()].filter((c) => c.size > 0)
    .map((c) => ({ ...c, paths: c.paths.sort((a, b) => nodes.get(b)!.size - nodes.get(a)!.size) }))
    .sort((a, b) => b.size - a.size);
}

export function write(db: DatabaseSync, machine: string, recs: Iterable<string>) {
  const t = tree(recs);
  const ins = db.prepare("INSERT INTO nodes VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  db.exec("BEGIN");
  for (const [path, n] of t.nodes) ins.run(machine, path, n.parent, n.name, key(path), n.size, n.dir ? 1 : 0, n.mtime);
  db.prepare("INSERT INTO scans VALUES (?, ?, 1, '', ?, ?, ?, ?)")
    .run(machine, Date.now(), JSON.stringify(t.parts), JSON.stringify(categories(t.nodes)), t.hidden, t.twice);
  db.exec("COMMIT");
  return t.nodes.size;
}

async function read(machine: string) {
  const [cmd, ...args] = machine === LOCAL ? ["bash", "-s"] : ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=20", machine, "bash", "-s"];
  const p = spawn(cmd!, args, { stdio: ["pipe", "pipe", "pipe"], timeout: 20 * 60_000 });
  const out: Buffer[] = [];
  let err = "";
  p.stdout.on("data", (b: Buffer) => out.push(b));
  p.stderr.setEncoding("utf8").on("data", (s: string) => (err += s));
  p.stdin.on("error", () => {}); // ssh that ended early; its exit code says why
  p.stdin.end(script(WINDOWS[machine]));
  const code = await new Promise<number | null>((done) => {
    p.on("error", () => done(null));
    p.on("close", done);
  });
  if (code !== 0) throw new Error(`ssh/du skončil kódom ${code} ${err.slice(0, 200)}`);
  return Buffer.concat(out).toString("utf8").split("\0").filter(Boolean);
}

async function main() {
  if (!LOCAL || TARGET === undefined) throw new Error("Run systemctl --user start disky on Dell (DISKY_LOCAL and DISKY_TARGET required)");
  process.umask(0o077);
  mkdirSync(STATE, { recursive: true, mode: 0o700 });
  const tmp = `${DB}.new`;
  rmSync(tmp, { force: true });
  const db = new DatabaseSync(tmp);
  db.exec("PRAGMA journal_mode = MEMORY; PRAGMA synchronous = OFF"); // a new file each time; a crash leaves the old one
  db.exec(SCHEMA);
  const old = existsSync(DB);
  if (old) db.exec(`ATTACH '${DB.replaceAll("'", "''")}' AS old`);
  await Promise.all(MACHINES.map(async (m) => {
    try {
      console.log(`${m}: ${write(db, m, await read(m))} položiek`);
    } catch (e) {
      const error = (e instanceof Error ? e.message : String(e)).slice(0, 300);
      console.log(`${m}: ${error}`);
      if (!old) return;
      db.prepare("INSERT INTO nodes SELECT * FROM old.nodes WHERE machine = ?").run(m);
      db.prepare("INSERT INTO scans SELECT machine, at, 0, ?, parts, cats, hidden, twice FROM old.scans WHERE machine = ?").run(error, m);
    }
  }));
  if (old) db.exec("DETACH old");
  db.exec("ANALYZE");
  db.close();
  renameSync(tmp, DB);
  if (TARGET) {
    // rsync writes a temporary file and renames it, so the server never reads half a database.
    const r = spawnSync("rsync", ["-a", "--chmod=F600", "--timeout=300", "-e", "ssh -o BatchMode=yes -o ConnectTimeout=20", DB, TARGET],
      { encoding: "utf8", timeout: 10 * 60_000 });
    if (r.status !== 0) throw new Error(`rsync do ${TARGET}: ${r.error?.message ?? r.stderr.slice(0, 200)}`);
  }
}

// Imported (by the tests) it only defines; run as `node zber/disky.ts` it measures.
if (import.meta.main) await main();
