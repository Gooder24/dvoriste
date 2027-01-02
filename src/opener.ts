// A list built on dell is replaced whole after each scan, so it is opened again when the file changes.
import { statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

/** Returns what opens the SQLite list at `path`; `missing` is the error shown while there is none. */
export function opener(path: string, missing: string) {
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
  return () => {
    const m = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
    if (m === undefined) throw new Error(missing);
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
    // Release the page cache when /stroje is idle; unref() so tests exit immediately.
    if (idle) clearTimeout(idle);
    idle = setTimeout(close, 120_000);
    idle.unref();
    return db;
  };
}
