// Tests for the file scan: `bun test zber` (or `bun run test`). The scan runs as a child process over a fake HOME in a
// temporary directory, with SUBORY_STATE there and SUBORY_TARGET empty, so it never reads the real machines, never
// writes ~/.local/state/subory and never replaces the web's list. It runs on Node, as on hp. PATH holds only the tools the scan needs and a fake
// `ssh`, so another machine is a second fake HOME and nothing goes over the network.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA, write } from "./subory.ts";

const SCRIPT = join(import.meta.dir, "subory.ts");
const NODE = Bun.which("node")!;
let root: string;
let bin: string;

/** Writes `files` (path relative to `home` → content) into a new fixture home. */
function home(name: string, files: Record<string, string>) {
  const h = join(root, name);
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(h, p)), { recursive: true });
    writeFileSync(join(h, p), body);
  }
  return h;
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "subory-test-"));
  bin = join(root, "bin");
  mkdirSync(bin);
  // Only what the scan script calls; no rsync, so a copy to hp could not even start.
  for (const tool of ["sh", "nice", "ionice", "find", "sed"]) symlinkSync(Bun.which(tool)!, join(bin, tool));
  // ssh <options> <host> sh -s: "answers" with REMOTE_HOME as its home, or fails like an unreachable host.
  writeFileSync(
    join(bin, "ssh"),
    `#!/bin/sh\n[ -n "$SSH_FAILS" ] && { echo "ssh: Could not resolve hostname: Name or service not known" >&2; exit 255; }\nHOME="$REMOTE_HOME" exec sh -s\n`,
  );
  chmodSync(join(bin, "ssh"), 0o755);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

function run(env: Record<string, string>) {
  const r = Bun.spawnSync([NODE, SCRIPT], {
    env: { PATH: bin, SUBORY_LOCAL: "asus", SUBORY_TARGET: "", ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

const dirsOf = (db: DatabaseSync, machine: string) =>
  (db.prepare("SELECT path FROM dirs WHERE machine = ? ORDER BY path").all(machine) as { path: string }[]).map((d) => d.path);
const filesOf = (db: DatabaseSync, machine: string) =>
  (db.prepare("SELECT d.path || '/' || f.name AS p FROM files f JOIN dirs d ON d.id = f.dir WHERE d.machine = ? ORDER BY p").all(machine) as { p: string }[]).map((f) => f.p);

test("importing the module does not scan", () => {
  const h = home("import", { "a.txt": "a" });
  const state = join(root, "state-import");
  const r = Bun.spawnSync([NODE, "--input-type=module", "-e", `const m = await import(${JSON.stringify(SCRIPT)}); console.log(typeof m.write)`], {
    env: { PATH: bin, HOME: h, SUBORY_MACHINES: "asus", SUBORY_STATE: state, SUBORY_TARGET: "" },
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(r.exitCode).toBe(0);
  expect(r.stdout.toString()).toBe("function\n");
  expect(existsSync(state)).toBe(false);
});

test("the scan leaves out node_modules, .git, .cache and hidden folders right in the home, except .work", () => {
  const h = home("exclusions", {
    "projekt/a.txt": "0123456789",
    "projekt/node_modules/x/index.js": "x",
    "projekt/.git/HEAD": "ref",
    "projekt/.cache/c": "c",
    "projekt/.skryty/vnoreny.txt": "kept: hidden but not right in the home",
    ".skryte/tajne.txt": "secret",
    ".cache/velke": "cache",
    ".work/repo/w.txt": "work",
    "dokument.txt": "d",
  });
  const state = join(root, "state-exclusions");
  const r = run({ HOME: h, SUBORY_MACHINES: "asus", SUBORY_STATE: state });
  expect(r.err).toBe("");
  expect(r.code).toBe(0);
  const db = new DatabaseSync(join(state, "subory.sqlite"), { readOnly: true });
  expect(filesOf(db, "asus")).toEqual(["~/.work/repo/w.txt", "~/dokument.txt", "~/projekt/.skryty/vnoreny.txt", "~/projekt/a.txt"]);
  const dirs = dirsOf(db, "asus");
  for (const gone of ["node_modules", ".git", ".cache", ".skryte"]) expect(dirs.some((d) => d.split("/").includes(gone))).toBe(false);
  expect(dirs).toContain("~/.work");
  db.close();
});

test("a folder's size is the sum of the files under it", () => {
  const h = home("sizes", { "f/a.txt": "0123456789", "f/b.txt": "abcdefghij", "f/c.txt": "ABCDEFGHIJ" });
  const state = join(root, "state-sizes");
  expect(run({ HOME: h, SUBORY_MACHINES: "asus", SUBORY_STATE: state }).code).toBe(0);
  const db = new DatabaseSync(join(state, "subory.sqlite"), { readOnly: true });
  expect(db.prepare("SELECT size, files FROM dirs WHERE machine = 'asus' AND path = '~/f'").get()).toEqual({ size: 30, files: 3 });
  expect(db.prepare("SELECT files, size, ok, error FROM scans WHERE machine = 'asus'").get()).toEqual({ files: 3, size: 30, ok: 1, error: "" });
  db.close();
});

test("write() stores each folder with its parent, size and count, and one scan row", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA);
  const files = ["a", "b", "c"].map((n, i) => `f\t10\t${100 * (i + 1)}\t~/f/${n}.txt`);
  expect(await write(db, "asus", [], ["d\t0\t1\t~", "d\t0\t1\t~/f", ...files])).toBe(3);
  expect(db.prepare("SELECT path, parent, name, size, files FROM dirs ORDER BY path").all()).toEqual([
    { path: "~", parent: "", name: "~", size: 30, files: 3 },
    { path: "~/f", parent: "~", name: "f", size: 30, files: 3 },
  ]);
  expect(db.prepare("SELECT SUM(size) AS s, COUNT(*) AS n FROM files").get()).toEqual({ s: 30, n: 3 });
  expect(db.prepare("SELECT machine, files, size, ok, error FROM scans").get()).toEqual({ machine: "asus", files: 3, size: 30, ok: 1, error: "" });
});

test("a machine that does not answer keeps its last scan, marked with the error", () => {
  const local = home("local", { "l/a.txt": "0123456789" });
  const remote = home("remote", { "r/x.txt": "0123456789", "r/y.txt": "0123456789" });
  const state = join(root, "state-carry");
  const first = run({ HOME: local, REMOTE_HOME: remote, SUBORY_MACHINES: "asus,nosuch", SUBORY_STATE: state });
  expect(first.code).toBe(0);
  let db = new DatabaseSync(join(state, "subory.sqlite"), { readOnly: true });
  const before = { dirs: dirsOf(db, "nosuch"), files: filesOf(db, "nosuch"), scan: db.prepare("SELECT at, files, size FROM scans WHERE machine = 'nosuch'").get() as { at: number; files: number; size: number } };
  db.close();
  expect(before.files).toEqual(["~/r/x.txt", "~/r/y.txt"]);

  const second = run({ HOME: local, SSH_FAILS: "1", SUBORY_MACHINES: "asus,nosuch", SUBORY_STATE: state });
  expect(second.code).toBe(0);
  expect(second.out).toContain("nosuch: nosuch: ssh/find skončil kódom 255");
  db = new DatabaseSync(join(state, "subory.sqlite"), { readOnly: true });
  expect(dirsOf(db, "nosuch")).toEqual(before.dirs);
  expect(filesOf(db, "nosuch")).toEqual(before.files);
  const scan = db.prepare("SELECT at, files, size, ok, error FROM scans WHERE machine = 'nosuch'").get() as { at: number; files: number; size: number; ok: number; error: string };
  expect({ at: scan.at, files: scan.files, size: scan.size }).toEqual(before.scan);
  expect(scan.ok).toBe(0);
  expect(String(scan.error)).toContain("Could not resolve hostname");
  expect(db.prepare("SELECT ok FROM scans WHERE machine = 'asus'").get()).toEqual({ ok: 1 });
  db.close();
});

test("a machine that never answered is only in the report", () => {
  const local = home("only-local", { "a.txt": "a" });
  const state = join(root, "state-never");
  const r = run({ HOME: local, SSH_FAILS: "1", SUBORY_MACHINES: "asus,nosuch", SUBORY_STATE: state });
  expect(r.code).toBe(0);
  const db = new DatabaseSync(join(state, "subory.sqlite"), { readOnly: true });
  expect(db.prepare("SELECT machine FROM scans").all()).toEqual([{ machine: "asus" }]);
  db.close();
});

test("with SUBORY_TARGET empty it does not call rsync (there is none on PATH) and still succeeds", () => {
  const h = home("no-rsync", { "a.txt": "a" });
  expect(Bun.which("rsync", { PATH: bin })).toBeNull();
  const r = run({ HOME: h, SUBORY_MACHINES: "asus", SUBORY_STATE: join(root, "state-no-rsync") });
  expect(r.err).toBe("");
  expect(r.code).toBe(0);
  // The same run with a target fails on the missing rsync, so the empty target is what skipped it.
  const withTarget = run({ HOME: h, SUBORY_MACHINES: "asus", SUBORY_STATE: join(root, "state-no-rsync"), SUBORY_TARGET: join(root, "copy.sqlite") });
  expect(withTarget.code).not.toBe(0);
});
