// Tests for the disk list: `bun test zber`. The tree is built from made-up records, and the script runs once over a
// small real folder tree with fake `df` and `sudo`, so nothing reads the real disks.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { makeDisks } from "../src/disks.ts";
import { categories, SCHEMA, tree, write } from "./disky.ts";

const MB = 1_000_000;
const n = (mb: number, path: string, type = "d") => `N\t${mb * MB}\t1700000000.5\t${type}\t${path}`;
const RECS = [
  "H\t/home/k",
  `P\t/dev/a\text4\t${1000 * MB}\t${310 * MB}\t/`,
  `P\t/dev/b\txfs\t${500 * MB}\t${90 * MB}\t/home`,
  `P\t/dev/w\tntfs3\t${900 * MB}\t${700 * MB}\tWindows`,
  n(300, "/"), n(200, "/usr"), n(60, "/var"), n(50, "/var/lib"), n(40, "/var/lib/docker"), n(5, "/var/libfoo/mylib"),
  n(100, "/home"), n(100, "/home/k"), n(40, "/home/k/.t3"), n(20, "/home/k/.claude"), n(25, "/home/k/Obhajoba práce"), n(25, "/home/k/Obhajoba práce/video.mp4", "f"),
  n(500, "Windows"), n(300, "Windows/Users"),
  "E",
];
let root: string;
beforeAll(() => { root = mkdtempSync(join(tmpdir(), "disky-test-")); });
afterAll(() => rmSync(root, { recursive: true, force: true }));

test("a mounted disk is added to the folders above it and the home is ~", () => {
  const t = tree(RECS);
  expect(t.nodes.get("/")!.size).toBe(400 * MB);
  expect(t.nodes.get("~")).toMatchObject({ size: 100 * MB, parent: "/home", name: "k" });
  expect(t.nodes.get("~/.t3")!.parent).toBe("~");
  expect(t.nodes.get("Windows")!.size).toBe(700 * MB); // what its disk says, not what could be listed
  expect(t.hidden).toBe(10 * MB);
  expect(t.twice).toBe(10 * MB);
});

test("the parts of a machine add up to everything listed", () => {
  const { nodes } = tree(RECS);
  const cats = categories(nodes);
  const of = (name: string) => cats.find((c) => c.name === name)!;
  expect(cats.reduce((a, c) => a + c.size, 0)).toBe(nodes.get("/")!.size + nodes.get("Windows")!.size);
  expect(of("Windows").size).toBe(700 * MB);
  expect(of("Konverzácie a T3 Code")).toEqual({ name: "Konverzácie a T3 Code", size: 60 * MB, paths: ["~/.t3", "~/.claude"] });
  expect(of("Škola").paths).toEqual(["~/Obhajoba práce"]);
  expect(of("Ostatné v domove").size).toBe(15 * MB);
  expect(of("Systém").size).toBe(60 * MB);
});

test("a list that was cut off is refused", () => {
  expect(() => tree(RECS.slice(0, -1))).toThrow("neúplný");
});

test("the site reads folders, the biggest files and a search without accents", () => {
  const file = join(root, "disky.sqlite");
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  write(db, "e540", RECS);
  db.close();
  const d = makeDisks(file);
  expect(d.summary()[0]).toMatchObject({ machine: "e540", ok: true, hidden: 10 * MB });
  expect(d.folder("e540", "")!.items.map((x) => x.path)).toEqual(["Windows", "/"]);
  expect(d.folder("e540", "~")).toMatchObject({ size: 100 * MB, small: 15 * MB, more: 0 });
  expect(d.folder("e540", "~/nie")).toBeNull();
  expect(d.folder("nie", "")).toBeNull();
  expect(d.biggest("e540").map((x) => x.name)).toEqual(["video.mp4"]);
  expect(d.search("obhajoba praca").hits).toEqual([]);
  expect(d.search("obhajoba prace").hits.map((x) => x.path)).toEqual(["~/Obhajoba práce"]);
  expect(d.search("prace video").hits.map((x) => x.name)).toEqual(["video.mp4"]);
  // A name that starts with the word comes before a bigger one that only holds it.
  expect(d.search("lib").hits.map((x) => x.path)).toEqual(["/var/lib", "/var/libfoo/mylib"]);
  expect(d.search("%").hits).toEqual([]);
});

test("the script lists folders and files over 1 MB and a machine that does not answer keeps its last list", () => {
  const disk = join(root, "disk");
  mkdirSync(join(disk, "a b"), { recursive: true });
  writeFileSync(join(disk, "a b", "veľký\nsúbor"), Buffer.alloc(3 * 1_048_576, 1));
  writeFileSync(join(disk, "malý"), "x");
  const bin = join(root, "bin");
  mkdirSync(bin);
  for (const tool of ["bash", "nice", "ionice", "du", "perl", "tail", "grep", "mktemp", "rm", "cat"]) symlinkSync(Bun.which(tool)!, join(bin, tool));
  const fake = (name: string, body: string) => { writeFileSync(join(bin, name), `#!${Bun.which("bash")}\n${body}\n`); chmodSync(join(bin, name), 0o755); };
  fake("df", `echo head; echo "/dev/x ext4 100000000 50000000 ${disk}"`);
  fake("sudo", "exit 1");
  fake("ssh", `[ -n "$SSH_FAILS" ] && { echo "no route" >&2; exit 255; }; exec bash -s`);
  const state = join(root, "state");
  const go = (env: Record<string, string>) =>
    Bun.spawnSync([Bun.which("node")!, join(import.meta.dir, "disky.ts")], { env: { PATH: bin, HOME: join(root, "h"), DISKY_STATE: state, DISKY_LOCAL: "dell", DISKY_TARGET: "", DISKY_MACHINES: "dell,hp", ...env } });
  const first = go({});
  expect(first.stderr.toString()).toBe("");
  const read = () => makeDisks(join(state, "disky.sqlite"));
  expect(read().folder("hp", disk)!.items.map((x) => [x.name, x.dir])).toEqual([["a b", 1]]);
  expect(read().folder("hp", `${disk}/a b`)!.items.map((x) => [x.name, x.dir])).toEqual([["veľký\nsúbor", 0]]);
  expect(go({ SSH_FAILS: "1" }).exitCode).toBe(0);
  expect(read().summary().map((s) => [s.machine, s.ok]).sort()).toEqual([["dell", true], ["hp", false]]);
  expect(read().folder("hp", `${disk}/a b`)!.items).toHaveLength(1);
});
