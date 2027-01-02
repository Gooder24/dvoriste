// What on Karchi's machines needs him, for the top of /stroje: one list made from the load, the processes, the file
// scan, the web backup and CLIProxyAPI. No I/O here, so the browser can use the same limits for its colours.
import type { Proxy } from "./ai.ts";
import type { Machine } from "./machines.ts";
import type { Procs } from "./processes.ts";
import { english } from "./words.ts";

export type Level = "bad" | "some";
/** `to` is the part of /stroje that shows the details. */
export type Alert = { level: Level; machine: string; text: string; detail: string; to: string };
export type Scan = { machine: string; at: number };

const GB = 1024 ** 3;
const HOUR = 3_600_000;
export const DISK_SHARE = 0.85;
export const RAM_SHARE = 0.9;
export const diskFree = (machine: string) => (machine === "hp" ? 3 : 10) * GB;

/** Colour of a disk: "bad" when it is nearly full, "some" over the limit, "ok" otherwise. */
export function diskLevel(machine: string, used: number, size: number): Level | "ok" {
  if (size - used < diskFree(machine) || used / size >= 0.95) return "bad";
  return used / size > DISK_SHARE ? "some" : "ok";
}

const TZ = "Europe/Bratislava";
const date = (ms: number) => new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TZ });
export const gb = (b: number) => (b / GB).toLocaleString("en-GB", { maximumFractionDigits: b < 10 * GB ? 1 : 0 });
const decimal = (b: number) => (b / 1e9).toLocaleString("en-GB", { maximumFractionDigits: b < 1e10 ? 1 : 0 }); // disks, as on the disks page

type Input = {
  machines: Machine[];
  /** null: the list could not be read. */
  procs: Procs | null;
  scans: Scan[] | null;
  /** Epoch ms of the newest nightly web backup, null when there is none. */
  backup: number | null;
  proxy: Proxy | null;
  now: number;
};

export function attention({ machines, procs, scans, backup, proxy, now }: Input): Alert[] {
  const out: Alert[] = [];
  const add = (level: Level, machine: string, text: string, detail: string, to: string) => out.push({ level, machine, text, detail, to });

  for (const m of machines) {
    // One missed sample is not an outage: the machine has to be silent for three minutes.
    if (m.state === "offline" && (m.seen === null || now - m.seen > 3 * 60_000)) {
      add("bad", m.id, "the machine is offline", m.seen === null ? "the collector has not reached it since it started" : `last answered ${date(m.seen)}`, "h-stroje");
    }
    if (m.state !== "ok") continue;
    for (const d of [...(m.disk ? [{ name: "", used: m.disk[0], size: m.disk[1] }] : []), ...m.disks]) {
      const level = diskLevel(m.id, d.used, d.size);
      if (level === "ok") continue;
      // A small disk is short of space long before it is full in percent.
      const name = d.name === "" ? "system disk" : d.name === "home" ? "home disk" : `disk ${d.name}`;
      const share = d.used / d.size;
      add(level, m.id, share > DISK_SHARE ? `${name} is ${Math.round(share * 100)}% full` : `${name} is low on space`, `${decimal(Math.max(0, d.size - d.used))} GB free`, "h-ulozisko");
    }
    if (m.mem && m.mem[0] / m.mem[1] > RAM_SHARE) add("bad", m.id, `RAM is ${Math.round((m.mem[0] / m.mem[1]) * 100)}% full`, `${gb(m.mem[0])} of ${gb(m.mem[1])} GB`, "h-stroje");
  }

  if (!procs) add("some", "asus", "the list of processes cannot be loaded", "so failed processes are unknown", "h-procesy");
  else {
    const failed = new Map<string, Procs["rows"]>();
    // The list of a machine that does not answer is old, and its outage is a row of its own.
    for (const p of procs.rows) if (p.status === "chyba" && !procs.offline.includes(p.device)) failed.set(p.device, [...(failed.get(p.device) ?? []), p]);
    for (const { id } of machines) {
      const list = (failed.get(id) ?? []).sort((a, b) => (Date.parse(b.last_run) || 0) - (Date.parse(a.last_run) || 0));
      if (!list.length) continue;
      const names = list.slice(0, 3).map((p) => (p.name.length > 48 ? `${p.name.slice(0, 47).trimEnd()}…` : p.name));
      add("bad", id, `${list.length} ${list.length === 1 ? "process" : "processes"} failed`, names.join(", ") + (list.length > 3 ? ` and ${list.length - 3} more` : ""), `p-${id}`);
    }
  }

  if (backup === null) add("bad", "hp", "the nightly web backup is missing", "there is none on asus", "p-hp");
  else if (now - backup > 36 * HOUR) add("bad", "hp", "the nightly web backup did not come", `the last one is from ${date(backup)}`, "p-hp");

  if (!scans) add("some", "hp", "the list of files cannot be read", "", "h-ulozisko");
  else {
    // x270 sleeps for days, its old list is expected.
    const old = scans.filter((s) => s.machine !== "x270" && now - s.at > 48 * HOUR);
    const newest = Math.max(0, ...scans.map((s) => s.at));
    if (now - newest > 48 * HOUR) add("some", "dell", "the file scan is not running", newest ? `the last list is from ${date(newest)}` : "no list yet", "h-ulozisko");
    else for (const s of old) add("some", s.machine, "the list of files is old", `from ${date(s.at)}`, `f-${s.machine}`);
  }

  if (!proxy) add("some", "asus", "the state of CLIProxyAPI is unknown", "the collector did not send it", "h-ai");
  else if (!proxy.reachable) add("bad", "asus", "CLIProxyAPI is down", proxy.service ? `the service runs, but ${english(proxy.problem || "neodpovedá")}` : "the service is not running", "h-ai");
  else
    for (const a of proxy.accounts) {
      if (a.state === "chyba") add("bad", "asus", `the proxy has an error with the account ${a.provider}, ${a.account}`, "", "h-ai");
      if (a.state === "expirovaný") add("bad", "asus", `the login of ${a.provider}, ${a.account} expired`, "sign it in to the proxy again", "h-ai");
      if (a.state === "limit") add("some", "asus", `the account ${a.provider}, ${a.account} is at its limit`, "", "h-ai");
    }

  return out.sort((a, b) => Number(a.level === "some") - Number(b.level === "some"));
}
