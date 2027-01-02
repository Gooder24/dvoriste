// Which files are on which machine, for /stroje: reads the list zber/subory.ts builds on dell and copies here
// (data/subory.sqlite). The file is replaced whole after each scan, so it is opened again when it changes.
import { statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { key } from "./key.ts";

export type Entry = { path: string; name: string; size: number; files: number; mtime: number };
export type FileHit = { machine: string; dir: string; name: string; size: number; mtime: number };

export function makeFiles(path: string) {
  let db: DatabaseSync | null = null;
  let seen = 0;
  let idle: ReturnType<typeof setTimeout> | null = null;
  const close = () => {
    if (idle) {
      clearTimeout(idle);
      idle = null;
    }
    db?.close();
    db = null;
  };
  const open = () => {
    const m = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
    if (m === undefined) throw new Error("Zoznam súborov ešte nie je, prvý príde z Dellu.");
    if (!db || m !== seen) {
      close();
      const next = new DatabaseSync(path, { readOnly: true });
      try {
        next.exec("PRAGMA cache_size = -500");
      } catch (e) {
        next.close();
        throw e;
      }
      db = next;
      seen = m;
    }
    // Release subory.sqlite page cache when /stroje is idle; unref() so tests exit immediately.
    if (idle) clearTimeout(idle);
    idle = setTimeout(close, 120_000);
    idle.unref();
    return db;
  };
  const DIR = "path, name, size, files, mtime";
  const LIMIT = 300;

  return {
    /** When each machine was scanned, epoch ms. */
    scans: () => open().prepare("SELECT machine, at FROM scans").all() as { machine: string; at: number }[],
    // Every machine with its last scan and its top folders (the home, on hp also /srv).
    summary() {
      const d = open();
      const scans = d.prepare("SELECT machine, at, files, size, ok, error FROM scans").all() as {
        machine: string; at: number; files: number; size: number; ok: number; error: string;
      }[];
      const roots = d.prepare(`SELECT ${DIR} FROM dirs WHERE machine = ? AND parent = '' ORDER BY path`);
      return scans.map((s) => ({ ...s, ok: s.ok === 1, roots: roots.all(s.machine) as Entry[] }));
    },
    // One folder: its folders by size, then its biggest files.
    folder(machine: string, dir: string) {
      const d = open();
      const self = d.prepare("SELECT id FROM dirs WHERE machine = ? AND path = ?").get(machine, dir) as { id: number } | undefined;
      if (!self) return null;
      const dirs = d.prepare(`SELECT ${DIR} FROM dirs WHERE machine = ? AND parent = ? ORDER BY size DESC`).all(machine, dir) as Entry[];
      const files = d.prepare("SELECT name, size, mtime FROM files WHERE dir = ? ORDER BY size DESC LIMIT ?").all(self.id, LIMIT + 1) as {
        name: string; size: number; mtime: number;
      }[];
      return { dirs, files: files.slice(0, LIMIT), more: files.length > LIMIT };
    },
    // Folders whose name holds every word of q, and files whose folder path and name together hold them, newest first.
    search(q: string) {
      const words = key(q).split(/\s+/).filter(Boolean).slice(0, 5);
      if (!words.length || words.join("").length < 2) return { dirs: [], files: [], more: false };
      const like = words.map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      const where = (col: string) => words.map(() => `${col} LIKE ? ESCAPE '\\'`).join(" AND ");
      const d = open();
      const dirs = d.prepare(`SELECT machine, ${DIR} FROM dirs WHERE ${where("key")} ORDER BY mtime DESC LIMIT 51`).all(...like) as (Entry & {
        machine: string;
      })[];
      const files = d
        .prepare(`SELECT d.machine, d.path AS dir, f.name, f.size, f.mtime FROM files f JOIN dirs d ON d.id = f.dir
                  WHERE ${where("(d.pkey || '/' || f.key)")} ORDER BY f.mtime DESC LIMIT 101`)
        .all(...like) as FileHit[];
      return { dirs: dirs.slice(0, 50), files: files.slice(0, 100), more: dirs.length > 50 || files.length > 100 };
    },
  };
}
