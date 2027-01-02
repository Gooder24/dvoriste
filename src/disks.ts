// What fills the disks, for /stroje/disky: reads the list zber/disky.ts builds on dell and copies here
// (data/disky.sqlite): every folder and file of 1 MB and more on the whole disk of each machine.
import { key } from "./key.ts";
import { opener } from "./opener.ts";

export type Part = { path: string; size: number; used: number };
export type Cat = { name: string; size: number; paths: string[] };
export type Scan = { machine: string; at: number; ok: boolean; parts: Part[]; cats: Cat[]; hidden: number; twice: number };
export type Node = { path: string; name: string; size: number; dir: number; mtime: number };
export type Folder = { size: number; items: Node[]; more: number; small: number };
export type Hit = Node & { machine: string };

const NODE = "path, name, size, dir, mtime";
const LIMIT = 200;
const HITS = 60;

export function makeDisks(path: string) {
  const open = opener(path, "The list of disks is not here yet, the first one comes from dell.");
  return {
    summary(): Scan[] {
      const rows = open().prepare("SELECT machine, at, ok, parts, cats, hidden, twice FROM scans").all() as {
        machine: string; at: number; ok: number; parts: string; cats: string; hidden: number; twice: number;
      }[];
      return rows.map((r) => ({ ...r, ok: r.ok === 1, parts: JSON.parse(r.parts), cats: JSON.parse(r.cats) }));
    },
    /** The biggest single files of a machine. */
    biggest: (machine: string) =>
      open().prepare(`SELECT ${NODE} FROM nodes WHERE machine = ? AND dir = 0 ORDER BY size DESC LIMIT 20`).all(machine) as Node[],
    /** One folder by size ("" = the top: the system, on e540 also Windows); `small` is what is under 1 MB each. */
    folder(machine: string, dir: string): Folder | null {
      const d = open();
      const items = d.prepare(`SELECT ${NODE} FROM nodes WHERE machine = ? AND parent = ? ORDER BY size DESC`).all(machine, dir) as Node[];
      const sum = items.reduce((a, n) => a + n.size, 0);
      const self = dir ? (d.prepare("SELECT size FROM nodes WHERE machine = ? AND path = ?").get(machine, dir) as { size: number } | undefined) : { size: sum };
      if (!self || (!dir && !items.length)) return null;
      return { size: self.size, items: items.slice(0, LIMIT), more: Math.max(0, items.length - LIMIT), small: Math.max(0, self.size - sum) };
    },
    /** What holds every word of q in its path and at least one in its own name: names with more of the words first (a
     *  word that starts a part of the name counts more than one inside it, "pdf" in "pypdf"), then by size. */
    search(q: string): { hits: Hit[]; more: boolean } {
      const words = key(q).split(/\s+/).filter(Boolean).slice(0, 5);
      if (!words.length || words.join("").length < 2) return { hits: [], more: false };
      const like = words.map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      const rows = open().prepare(`SELECT machine, ${NODE} FROM nodes WHERE ${words.map(() => "key LIKE ? ESCAPE '\\'").join(" AND ")} ORDER BY size DESC`);
      const found: { hit: Hit; score: number }[] = [];
      for (const hit of rows.iterate(...like) as Iterable<Hit>) {
        const name = key(hit.name);
        let score = 0;
        for (const w of words) {
          const i = name.indexOf(w);
          if (i >= 0) score += i === 0 || /[^\p{L}\p{N}]/u.test(name[i - 1]!) ? 2 : 1;
        }
        if (score) found.push({ hit, score });
      }
      found.sort((x, y) => y.score - x.score); // stable, so equal names stay by size
      return { hits: found.slice(0, HITS).map((f) => f.hit), more: found.length > HITS };
    },
  };
}
