// What on Karchi's machines needs him, for the top of /stroje: one list made from the load, the processes, the file
// scan, the web backup and CLIProxyAPI. No I/O here, so the browser can use the same limits for its colours.
import type { Proxy } from "./ai.ts";
import type { Machine } from "./machines.ts";
import type { Procs } from "./processes.ts";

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
const date = (ms: number) => new Date(ms).toLocaleString("sk-SK", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: TZ });
export const gb = (b: number) => (b / GB).toLocaleString("sk-SK", { maximumFractionDigits: b < 10 * GB ? 1 : 0 });
const decimal = (b: number) => (b / 1e9).toLocaleString("sk-SK", { maximumFractionDigits: b < 1e10 ? 1 : 0 }); // disks, as on the disks page
const plural = (n: number, one: string, few: string, many: string) => `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`;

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
      add("bad", m.id, "stroj je nedostupný", m.seen === null ? "zberač sa naň nedostal, odkedy beží" : `naposledy odpovedal ${date(m.seen)}`, "h-stroje");
    }
    if (m.state !== "ok") continue;
    for (const d of [...(m.disk ? [{ name: "", used: m.disk[0], size: m.disk[1] }] : []), ...m.disks]) {
      const level = diskLevel(m.id, d.used, d.size);
      if (level === "ok") continue;
      // A small disk is short of space long before it is full in percent.
      const [name, at] = d.name === "" ? ["systémový disk", "na systémovom disku"] : d.name === "home" ? ["disk s domovom", "na disku s domovom"] : [`disk ${d.name}`, `na disku ${d.name}`];
      const share = d.used / d.size;
      add(level, m.id, share > DISK_SHARE ? `${name} je plný na ${Math.round(share * 100)} %` : `${at} je málo miesta`, `voľných ${decimal(Math.max(0, d.size - d.used))} GB`, "h-ulozisko");
    }
    if (m.mem && m.mem[0] / m.mem[1] > RAM_SHARE) add("bad", m.id, `RAM je plná na ${Math.round((m.mem[0] / m.mem[1]) * 100)} %`, `${gb(m.mem[0])} z ${gb(m.mem[1])} GB`, "h-stroje");
  }

  if (!procs) add("some", "asus", "zoznam procesov sa nedá načítať", "chyby procesov preto nepoznám", "h-procesy");
  else {
    const failed = new Map<string, Procs["rows"]>();
    // The list of a machine that does not answer is old, and its outage is a row of its own.
    for (const p of procs.rows) if (p.status === "chyba" && !procs.offline.includes(p.device)) failed.set(p.device, [...(failed.get(p.device) ?? []), p]);
    for (const { id } of machines) {
      const list = (failed.get(id) ?? []).sort((a, b) => (Date.parse(b.last_run) || 0) - (Date.parse(a.last_run) || 0));
      if (!list.length) continue;
      const names = list.slice(0, 3).map((p) => (p.name.length > 48 ? `${p.name.slice(0, 47).trimEnd()}…` : p.name));
      add("bad", id, `${plural(list.length, "proces", "procesy", "procesov")} s chybou`, names.join(", ") + (list.length > 3 ? ` a ${plural(list.length - 3, "ďalší", "ďalšie", "ďalších")}` : ""), `p-${id}`);
    }
  }

  if (backup === null) add("bad", "hp", "nočná záloha webov chýba", "na asuse nie je žiadna", "p-hp");
  else if (now - backup > 36 * HOUR) add("bad", "hp", "nočná záloha webov neprišla", `posledná je z ${date(backup)}`, "p-hp");

  if (!scans) add("some", "hp", "zoznam súborov sa nedá prečítať", "", "h-ulozisko");
  else {
    // x270 sleeps for days, its old list is expected.
    const old = scans.filter((s) => s.machine !== "x270" && now - s.at > 48 * HOUR);
    const newest = Math.max(0, ...scans.map((s) => s.at));
    if (now - newest > 48 * HOUR) add("some", "dell", "zber súborov nebeží", newest ? `posledný zoznam je z ${date(newest)}` : "zatiaľ žiadny zoznam", "h-ulozisko");
    else for (const s of old) add("some", s.machine, "zoznam súborov je starý", `z ${date(s.at)}`, `f-${s.machine}`);
  }

  if (!proxy) add("some", "asus", "stav CLIProxyAPI nepoznám", "zberač ho neposlal", "h-ai");
  else if (!proxy.reachable) add("bad", "asus", "CLIProxyAPI nefunguje", proxy.service ? `služba beží, ale ${proxy.problem || "neodpovedá"}` : "služba nebeží", "h-ai");
  else
    for (const a of proxy.accounts) {
      if (a.state === "chyba") add("bad", "asus", `účet ${a.provider}, ${a.account} má v proxy chybu`, "", "h-ai");
      if (a.state === "expirovaný") add("bad", "asus", `účtu ${a.provider}, ${a.account} vypršalo prihlásenie`, "treba ho v proxy prihlásiť znova", "h-ai");
      if (a.state === "limit") add("some", "asus", `účet ${a.provider}, ${a.account} je na limite`, "", "h-ai");
    }

  return out.sort((a, b) => Number(a.level === "some") - Number(b.level === "some"));
}
