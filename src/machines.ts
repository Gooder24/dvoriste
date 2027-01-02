// Live load of Karchi's machines, from the Prehľad dvora collector on asus (karchi-skills
// inventory/automations). Asking for it switches the collector to 5-second samples for 20 s, so the
// page only asks while someone looks at it.
import { readFileSync } from "node:fs";
import { get } from "node:https";
import { cleanProxy, type Proxy } from "./ai.ts";

// Caddy on asus signs it with its own root (~/matrix-spike/web/pki/root.crt there), copied next to the service.
const STATS = process.env.STATS_URL ?? "https://asus-vivobook-x1504v:8443/_automations/stats";  // the real address is set in the service unit on hp (Environment=), not in this public repo
const CA = process.env.STATS_CA ? readFileSync(process.env.STATS_CA, "utf8") : undefined;

export function getJson(url: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = get(url, { ca: CA, timeout: 10_000 }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c: string) => (body += c));
      res.on("end", () => {
        if (res.statusCode !== 200) return reject(new Error(`stats ${res.statusCode}`));
        try {
          resolve(JSON.parse(body));
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on("timeout", () => req.destroy(new Error("stats timeout")));
    req.on("error", reject);
  });
}

export const ORDER = ["asus", "dell", "e540", "hp", "x270", "vps"] as const;
const ABOUT: Record<(typeof ORDER)[number], string> = {
  asus: "heavy builds, Weft, agents",
  dell: "T3, songbook development",
  e540: "T3, agents",
  hp: "web hosting",
  x270: "Karchi's laptop",
  vps: "live SPOTREX",
};

type Host = {
  cpu: number | null;
  mem: [number, number] | null;
  disk: [number, number] | null;
  temp: number | null;
  load: [number, number, number] | null;
  uptime: number | null;
  battery: { percent: number; status: string } | null;
  history: [number, number][];
  cpu_model: string | null;
  threads: number | null;
  os: string | null;
  offline: boolean;
  error: string | null;
  // The last 24 hours: CPU in %, RAM in bytes, and the epoch seconds of each and of the first sample.
  cpu_peak_24h: number | null;
  cpu_peak_at: number | null;
  mem_peak_24h: number | null;
  mem_peak_at: number | null;
  peak_since: number | null;
  /** Disks beside the main one, such as a plugged-in external drive. */
  disks: { name: string; used: number; size: number }[];
  /** The maximum of each of the last 60 minutes: minute of the epoch, CPU in %, RAM in bytes. */
  hour: [number, number | null, number][];
  seen: number | null;
};

/** "asleep": x270, a notebook that is off most of the day. "unknown": nobody could measure it now. */
export type State = "ok" | "offline" | "asleep" | "unknown";
type Peak = { value: number; at: number };
export type Machine = Pick<Host, "cpu" | "mem" | "disk" | "temp" | "load" | "uptime" | "battery" | "history" | "cpu_model" | "threads" | "os" | "disks" | "hour"> & {
  id: string;
  about: string;
  state: State;
  /** Epoch ms of the last answer. */
  seen: number | null;
  peak: { cpu: Peak | null; mem: Peak | null; since: number } | null;
};
export type Job = { name: string; cpu: number; mem: number; seconds: number };
export type Load = {
  machines: Machine[];
  usage: Usage;
  /** Heavy jobs running on asus now. */
  jobs: Job[];
  /** Epoch ms of the newest web backup on asus. */
  backup: number | null;
  proxy: Proxy | null;
};

/** Live CPU % and RAM bytes of each running process, by its id in src/processes.ts. */
export type Usage = Record<string, { cpu: number; mem: number }>;

// The collector reaches vps only through x270, so while x270 sleeps nobody knows how vps is.
const VIA: Record<string, string> = { vps: "x270" };
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const peak = (value: unknown, at: unknown): Peak | null => (num(value) === null || num(at) === null ? null : { value: num(value)!, at: num(at)! * 1000 });

export function stateOf(id: string, hosts: Record<string, Partial<Host>>): State {
  const h = hosts[id];
  if (!h) return "unknown";
  if (!h.offline) return "ok";
  if (id === "x270") return "asleep";
  const via = VIA[id];
  return via && hosts[via]?.offline !== false ? "unknown" : "offline";
}

export function clean(body: Record<string, unknown>): Load {
  const hosts = (body.hosts ?? {}) as Record<string, Partial<Host>>;
  const usage: Usage = {};
  for (const [id, p] of Object.entries((body.procs ?? {}) as Record<string, unknown>)) {
    const { cpu, mem } = (p ?? {}) as Record<string, unknown>;
    if (typeof cpu === "number" && typeof mem === "number") usage[id] = { cpu, mem };
  }
  const machines = ORDER.map((id): Machine => {
    const h = hosts[id] ?? {};
    return {
      id,
      about: ABOUT[id],
      state: stateOf(id, hosts),
      seen: h.seen ? h.seen * 1000 : null,
      cpu: h.cpu ?? null,
      mem: h.mem ?? null,
      disk: h.disk ?? null,
      disks: (h.disks ?? []).flatMap((d) => (typeof d.name === "string" && num(d.used) !== null && num(d.size) ? [{ name: d.name.slice(0, 40), used: d.used, size: d.size }] : [])),
      peak: h.peak_since ? { cpu: peak(h.cpu_peak_24h, h.cpu_peak_at), mem: peak(h.mem_peak_24h, h.mem_peak_at), since: h.peak_since * 1000 } : null,
      temp: h.temp || null,
      load: h.load ?? null,
      uptime: h.uptime ?? null,
      battery: h.battery ?? null,
      history: h.history ?? [],
      hour: (Array.isArray(h.hour) ? h.hour : []).flatMap((r) => (Array.isArray(r) && num(r[0]) !== null && num(r[2]) !== null ? [[r[0], num(r[1]), r[2]] as [number, number | null, number]] : [])),
      cpu_model: h.cpu_model?.replace(/\s+/g, " ").trim() ?? null,
      threads: h.threads ?? null,
      os: h.os ?? null,
    };
  });
  const jobs = (Array.isArray(body.jobs) ? (body.jobs as Record<string, unknown>[]) : []).flatMap((j) =>
    typeof j?.name === "string" ? [{ name: j.name.slice(0, 80), cpu: num(j.cpu) ?? 0, mem: num(j.mem) ?? 0, seconds: num(j.seconds) ?? 0 }] : [],
  );
  const backup = num((body.backup as Record<string, unknown> | undefined)?.at);
  return { machines, usage, jobs, backup: backup === null ? null : backup * 1000, proxy: cleanProxy(body.proxy) };
}

let cache: { at: number; load: Load } | null = null;

export async function machines(): Promise<Load> {
  if (cache && Date.now() - cache.at < 4_000) return cache.load;
  const load = clean((await getJson(STATS)) as Record<string, unknown>);
  cache = { at: Date.now(), load };
  return load;
}
