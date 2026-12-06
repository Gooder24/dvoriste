// Live load of Karchi's machines, from the Prehľad dvora collector on asus (karchi-skills
// inventory/automations). Asking for it switches the collector to 5-second samples for 20 s, so the
// page only asks while someone looks at it.
import { readFileSync } from "node:fs";
import { get } from "node:https";

// Caddy on asus signs it with its own root (~/matrix-spike/web/pki/root.crt there), copied next to the service.
const STATS = process.env.STATS_URL ?? "https://100.110.180.15:8443/_automations/stats";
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
  asus: "ťažké buildy, Weft, agenti",
  dell: "T3, vývoj spevníka",
  e540: "T3, agenti",
  hp: "hosting webov",
  x270: "Karchiho notebook",
  vps: "ostrý SPOTREX",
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
};

export type Machine = Omit<Host, "error"> & { id: string; about: string };

/** Live CPU % and RAM bytes of each running process, by its id in src/processes.ts. */
export type Usage = Record<string, { cpu: number; mem: number }>;

let cache: { at: number; data: Machine[]; usage: Usage } | null = null;

export async function machines(): Promise<{ machines: Machine[]; usage: Usage }> {
  if (cache && Date.now() - cache.at < 4_000) return { machines: cache.data, usage: cache.usage };
  const body = (await getJson(STATS)) as { hosts: Record<string, Partial<Host>>; procs?: Record<string, unknown> };
  const usage: Usage = {};
  for (const [id, p] of Object.entries(body.procs ?? {})) {
    const { cpu, mem } = (p ?? {}) as Record<string, unknown>;
    if (typeof cpu === "number" && typeof mem === "number") usage[id] = { cpu, mem };
  }
  const data = ORDER.map((id) => {
    const h = body.hosts[id] ?? { offline: true };
    return {
      id,
      about: ABOUT[id],
      cpu: h.cpu ?? null,
      mem: h.mem ?? null,
      disk: h.disk ?? null,
      temp: h.temp || null,
      load: h.load ?? null,
      uptime: h.uptime ?? null,
      battery: h.battery ?? null,
      history: h.history ?? [],
      cpu_model: h.cpu_model?.replace(/\s+/g, " ").trim() ?? null,
      threads: h.threads ?? null,
      os: h.os ?? null,
      offline: h.offline ?? true,
    };
  });
  cache = { at: Date.now(), data, usage };
  return { machines: data, usage };
}
