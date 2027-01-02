// What /stroje reports as needing attention, and that nothing secret passes from the collector to the browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanProxy, cleanTokens } from "./ai.ts";
import { attention } from "./attention.ts";
import { clean, stateOf } from "./machines.ts";
import type { Proc } from "./processes.ts";

const NOW = Date.UTC(2026, 11, 22, 12);
const HOUR = 3_600_000;
const GB = 1024 ** 3;
const host = (over: Record<string, unknown> = {}) => ({ offline: false, seen: NOW / 1000 - 5, cpu: 10, mem: [4 * GB, 16 * GB], disk: [100 * GB, 400 * GB], ...over });
const PROXY = { service: true, reachable: true, problem: null, accounts: [{ provider: "Claude", account: "eSYST", state: "ok", limits: [] }] };

function run({ hosts = {}, procs = [], offline = [], scans = 1, backup = 10, proxy = PROXY }: {
  hosts?: Record<string, unknown>; procs?: Partial<Proc>[]; offline?: string[]; scans?: number; backup?: number | null; proxy?: unknown;
} = {}) {
  const all = Object.fromEntries(["asus", "dell", "e540", "hp", "x270", "vps"].map((id) => [id, host()]));
  const load = clean({ hosts: { ...all, ...hosts }, proxy, backup: { at: backup === null ? null : (NOW - backup * HOUR) / 1000 } });
  return attention({
    ...load,
    procs: { rows: procs as Proc[], offline, at: NOW },
    scans: ["asus", "hp"].map((machine) => ({ machine, at: NOW - scans * HOUR })).concat({ machine: "x270", at: NOW - 200 * HOUR }),
    now: NOW,
  });
}
const said = (r: ReturnType<typeof run>) => r.map((a) => `${a.machine}: ${a.text}`);

test("nothing wrong gives an empty list, also with a sleeping x270", () => {
  assert.deepEqual(run(), []);
  assert.deepEqual(run({ hosts: { x270: host({ offline: true, seen: NOW / 1000 - 9e4 }) } }), []);
});

test("a machine is reported only after three silent minutes", () => {
  assert.deepEqual(said(run({ hosts: { dell: host({ offline: true, seen: NOW / 1000 - 60 }) } })), []);
  assert.deepEqual(said(run({ hosts: { dell: host({ offline: true, seen: NOW / 1000 - 600 }) } })), ["dell: the machine is offline"]);
  assert.deepEqual(said(run({ hosts: { e540: { offline: true } } })), ["e540: the machine is offline"]);
});

test("vps is unknown, not broken, while x270 it is measured through sleeps", () => {
  const off = host({ offline: true, seen: NOW / 1000 - 600 });
  assert.equal(stateOf("vps", { vps: off, x270: off } as never), "unknown");
  assert.deepEqual(run({ hosts: { vps: off, x270: off } }), []);
  assert.deepEqual(said(run({ hosts: { vps: off } })), ["vps: the machine is offline"]);
});

test("disks: over 85 %, under 10 GB free, and under 3 GB on hp", () => {
  const disk = (id: string, used: number, size: number) => run({ hosts: { [id]: host({ disk: [used * GB, size * GB] }) } });
  assert.equal(disk("asus", 85, 100).length, 0);
  assert.deepEqual(disk("asus", 86, 100).map((a) => [a.level, a.text]), [["some", "system disk is 86% full"]]);
  assert.equal(disk("asus", 465, 477)[0]?.level, "bad");
  assert.deepEqual(disk("asus", 31, 40).map((a) => [a.level, a.text]), [["bad", "system disk is low on space"]]);
  assert.equal(disk("hp", 31, 40).length, 0);
  assert.equal(disk("hp", 38, 40)[0]?.level, "bad");
  assert.deepEqual(said(run({ hosts: { asus: host({ disks: [{ name: "Hitachi", used: 95 * GB, size: 100 * GB }] }) } })), ["asus: disk Hitachi is 95% full"]);
});

test("RAM over 90 %", () => {
  assert.equal(run({ hosts: { hp: host({ mem: [90, 100] }) } }).length, 0);
  assert.deepEqual(said(run({ hosts: { hp: host({ mem: [91, 100] }) } })), ["hp: RAM is 91% full"]);
});

test("failed processes are one row per machine, the latest first, without a machine that does not answer", () => {
  const p = (device: string, name: string, last_run = "", status = "chyba") => ({ device, name, status, last_run });
  const r = run({ procs: [p("asus", "stará", "2026-11-01T00:00:00Z"), p("asus", "nová", "2026-12-22T00:00:00Z"), p("asus", "c"), p("asus", "d"), p("hp", "ok", "", "beží"), p("x270", "x")], offline: ["x270"] });
  assert.deepEqual(r.map((a) => [a.machine, a.text, a.detail, a.to]), [["asus", "4 processes failed", "nová, stará, c and 1 more", "p-asus"]]);
});

test("web backup after 36 hours, file scan after 48", () => {
  assert.equal(run({ backup: 35 }).length, 0);
  assert.deepEqual(said(run({ backup: 37 })), ["hp: the nightly web backup did not come"]);
  assert.deepEqual(said(run({ backup: null })), ["hp: the nightly web backup is missing"]);
  assert.equal(run({ scans: 47 }).length, 0);
  assert.deepEqual(said(run({ scans: 49 })), ["dell: the file scan is not running"]);
});

test("proxy that does not answer and accounts in trouble, errors before warnings", () => {
  assert.deepEqual(said(run({ proxy: { ...PROXY, reachable: false, problem: "neodpovedá" } })), ["asus: CLIProxyAPI is down"]);
  const accounts = ["limit", "expirovaný", "chyba", "vypnutý", "ok"].map((state) => ({ provider: "Codex", account: "Môj", state, limits: [] }));
  assert.deepEqual(run({ proxy: { ...PROXY, accounts } }).map((a) => a.level), ["bad", "bad", "some"]);
});

test("24 h maxima come through with their time, and are missing until the first sample", () => {
  const m = clean({ hosts: { asus: host({ cpu_peak_24h: 91.5, cpu_peak_at: 1000, mem_peak_24h: 5, mem_peak_at: 2000, peak_since: 500 }), dell: host({ cpu_peak_24h: null, mem_peak_24h: 5, mem_peak_at: 1, peak_since: 1 }) } }).machines;
  assert.deepEqual(m[0]?.peak, { cpu: { value: 91.5, at: 1_000_000 }, mem: { value: 5, at: 2_000_000 }, since: 500_000 });
  assert.equal(m[1]?.peak?.cpu, null);
  assert.equal(m[2]?.peak, null);
});

test("no key, token or mail of the proxy reaches the browser", () => {
  const secrets = { access_token: "tajne-1", management_key: "tajne-2", email: "a@esyst.sk", path: "/home/x/tajne-3.json" };
  const proxy = { ...PROXY, ...secrets, problem: "Bearer tajne-4", accounts: [{ ...PROXY.accounts[0], ...secrets, account: "b@esyst.sk", status_message: "tajne-5", limits: [{ window_s: 1, used: 0.5, ...secrets }] }] };
  const tokens = { days: [{ day: "2026-12-22", fresh: 1, ...secrets }], windows: { "7": { model: [["c@esyst.sk", 5, 1]], ...secrets } }, sources: [{ machine: "asus", at: 1, ok: true, ...secrets }], ...secrets };
  const text = JSON.stringify([cleanProxy(proxy), cleanTokens(tokens), clean({ hosts: { asus: { ...host(), ...secrets } }, proxy, ...secrets })]);
  assert.doesNotMatch(text, /tajne|@|access_token|management/);
});
