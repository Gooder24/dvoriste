// Every process of Karchi's machines that runs all the time or on a schedule (systemd, cron, T3, Hermes, Docker),
// from the same Prehľad dvora collector on asus as the load (karchi-skills inventory/automations, the list behind
// Weft's "Automatizácie"). The collector refreshes it every five minutes, so one fetch a minute is plenty.
import { getJson } from "./machines.ts";

const DATA = process.env.PROCS_URL ?? "https://100.110.180.15:8443/_automations/data";

const FIELDS = [
  "id", "kind", "name", "device", "status", "technical", "purpose", "schedule", "next_run", "last_run",
  "last_status", "started", "path", "command", "ai", "model", "provider", "subscription",
] as const;
export type Proc = Record<(typeof FIELDS)[number], string>;
export type Procs = { rows: Proc[]; offline: string[]; at: number };

let cache: Procs | null = null;

export async function processes(): Promise<Procs> {
  if (cache && Date.now() - cache.at < 60_000) return cache;
  const body = (await getJson(DATA)) as { rows?: unknown; hosts?: unknown };
  if (!Array.isArray(body.rows)) throw new Error("procesy: bez zoznamu");
  // Only text fields go to the page; anything else the collector adds later stays on asus.
  const rows = body.rows.flatMap((r: Record<string, unknown> | null) => {
    if (!r || typeof r.id !== "string" || typeof r.device !== "string") return [];
    return [Object.fromEntries(FIELDS.map((f) => [f, typeof r[f] === "string" ? r[f] : ""])) as Proc];
  });
  const offline = Array.isArray(body.hosts)
    ? body.hosts.flatMap((h: Record<string, unknown> | null) => (h && h.offline === true && typeof h.device === "string" ? [h.device] : []))
    : [];
  cache = { rows, offline, at: Date.now() };
  return cache;
}
