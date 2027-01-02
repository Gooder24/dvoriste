// Every disk of every machine as one list, so the overview, the disks page and a folder's machine never show two
// different numbers: the parts come from the whole-disk scan (src/disks.ts, five times a day, Windows on e540 too) and
// the live load (src/machines.ts) replaces what it measures now and adds vps and plugged-in disks. No I/O here.
import type { Scan } from "./disks.ts";
import type { Machine } from "./machines.ts";

/** `own`: an external disk, listed on a line of its own. */
export type Volume = { machine: string; name: string; used: number; size: number; own: boolean };

const NAMES: Record<string, string> = { "/": "systém", "/home": "domov" };
const SMALL = 5e9; // /boot and the like

export function volumes(machines: Pick<Machine, "id" | "disk" | "disks">[], scans: Pick<Scan, "machine" | "parts">[]): Volume[] {
  const ids = [...new Set([...machines.map((m) => m.id), ...scans.map((s) => s.machine)])];
  return ids.flatMap((id) => {
    const m = machines.find((x) => x.id === id);
    const parts = scans.find((s) => s.machine === id)?.parts.filter((p) => p.size > SMALL) ?? [];
    const live = new Map<string, { used: number; size: number }>();
    if (m?.disk) live.set("/", { used: m.disk[0], size: m.disk[1] });
    for (const d of m?.disks ?? []) live.set(d.name === "home" ? "/home" : d.name, d);
    const out = parts.map((p): Volume => ({ machine: id, name: NAMES[p.path] ?? p.path, used: p.used, size: p.size, own: false, ...pick(live, p.path) }));
    for (const [path, d] of live) {
      if (d.size > 0) out.push({ machine: id, name: NAMES[path] ?? path, used: d.used, size: d.size, own: !(path in NAMES) });
    }
    return out;
  });
}
function pick(live: Map<string, { used: number; size: number }>, path: string) {
  const d = live.get(path);
  live.delete(path);
  return d && d.size > 0 ? { used: d.used, size: d.size } : {};
}
