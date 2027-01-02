// CLIProxyAPI's state and the AI tokens of the last 30 days, from the Prehľad dvora collector on asus. The proxy's keys
// never leave asus; the fields are still picked one by one here, so nothing the collector adds later reaches the page.
import { getJson } from "./machines.ts";

const DATA = process.env.AI_URL ?? "https://asus-vivobook-x1504v:8443/_automations/ai";  // the real address is set in the service unit on hp (Environment=), not in this public repo

const STATES = ["ok", "limit", "chyba", "expirovaný", "vypnutý"] as const;
export type Account = {
  provider: string;
  account: string;
  state: (typeof STATES)[number];
  limits: { window_s: number; used: number; resets_at: number | null }[];
  requests: number;
  failed: number;
};
export type Proxy = { service: boolean; reachable: boolean; problem: string; accounts: Account[] };
/** Name, new tokens, sessions (null for the folded rest). */
export type Share = [string, number, number | null];
export type Window = { fresh: number; cached: number; output: number; sessions: number; model: Share[]; machine: Share[]; project: Share[] };
export type Day = { day: string; fresh: number; cached: number; output: number; sessions: number };
export type Tokens = { days: Day[]; windows: { "7": Window; "30": Window }; sources: { machine: string; at: number; ok: boolean }[] };
export type Ai = { proxy: Proxy | null; tokens: Tokens | null; missing: string[]; at: number };

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
// A name for the page: short, and nothing that looks like a mail address or a key.
const word = (v: unknown) => (typeof v !== "string" || /@|\b(sk|gh[pousr]|eyJ)[-_\w]{12,}|bearer/i.test(v) ? "" : v.slice(0, 60));

export function cleanProxy(v: unknown): Proxy | null {
  if (!v) return null;
  const p = obj(v);
  return {
    service: p.service === true,
    reachable: p.reachable === true,
    problem: word(p.problem),
    accounts: list(p.accounts).map((x) => {
      const a = obj(x);
      return {
        provider: word(a.provider) || "Account",
        account: word(a.account) || "no name",
        state: STATES.find((s) => s === a.state) ?? "chyba",
        limits: list(a.limits).map(obj).map((l) => ({ window_s: num(l.window_s), used: num(l.used), resets_at: num(l.resets_at) || null })),
        requests: num(a.requests),
        failed: num(a.failed),
      };
    }),
  };
}

export function cleanTokens(v: unknown): Tokens | null {
  if (!v) return null;
  const t = obj(v);
  const sums = (r: Raw) => ({ fresh: num(r.fresh), cached: num(r.cached), output: num(r.output), sessions: num(r.sessions) });
  const shares = (x: unknown): Share[] => list(x).map(list).map(([name, n, s]) => [word(name) || "iné", num(n), typeof s === "number" ? s : null]);
  const window = (x: unknown): Window => {
    const w = obj(x);
    return { ...sums(w), model: shares(w.model), machine: shares(w.machine), project: shares(w.project) };
  };
  const windows = obj(t.windows);
  return {
    days: list(t.days).map(obj).filter((d) => /^\d{4}-\d\d-\d\d$/.test(String(d.day))).map((d) => ({ day: String(d.day), ...sums(d) })),
    windows: { "7": window(windows["7"]), "30": window(windows["30"]) },
    sources: list(t.sources).map(obj).map((s) => ({ machine: word(s.machine), at: num(s.at) * 1000, ok: s.ok === true })),
  };
}

let cache: Ai | null = null;

export async function ai(): Promise<Ai> {
  if (cache && Date.now() - cache.at < 60_000) return cache;
  const body = obj(await getJson(DATA));
  cache = { proxy: cleanProxy(body.proxy), tokens: cleanTokens(body.tokens), missing: list(body.missing).map(word).filter(Boolean), at: Date.now() };
  return cache;
}
