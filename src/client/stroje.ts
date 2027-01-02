// /stroje/zive, the app Stroje without its disks: the overview (numbers, the last hour, what needs attention, services),
// the load of each machine, every process of each machine (failures, what runs now with live CPU and RAM, what runs
// later, then the folded rest), the AI tokens, CLIProxyAPI and the websites. Load comes every 5 s while the tab is
// visible, the rest every minute. Ctrl+F finds folded rows too.
import type { Ai, Share, Tokens } from "../ai.ts";
import { diskLevel, gb, type Alert } from "../attention.ts";
import { emblem, line, plate, type Line } from "../ikony.ts";
import type { Job, Machine, Usage } from "../machines.ts";
import type { Proc, Procs } from "../processes.ts";
import type { Volume } from "../volumes.ts";
import { english, schedule } from "../words.ts";
import { $, esc, gauge, getJson, live, percent, ring, showPart, size, stat } from "./spolocne.ts";

const ORDER_IDS = ["asus", "dell", "e540", "hp", "x270", "vps"];

// Draws only what changed, so a refresh neither flickers nor takes the keyboard focus from a link.
const painted = new Map<string, string>();
function paint(id: string, html: string) {
  if (painted.get(id) === html) return;
  painted.set(id, html);
  const el = $<HTMLElement>(`#${id}`);
  const old = el.contains(document.activeElement) ? document.activeElement : null;
  const at = old?.getAttribute("href"), chart = (old as HTMLElement | null)?.dataset.chart;
  el.innerHTML = html;
  if (at || chart) el.querySelector<HTMLElement>(at ? `[href="${CSS.escape(at)}"]` : `[data-chart="${chart}"]`)?.focus();
}
const level = (x: number | null) => (x === null ? "" : x >= 0.9 ? "bad" : x >= 0.7 ? "some" : "ok");

function since(s: number | null) {
  if (s === null) return "–";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}
const ago = (t: number) => (Date.now() - t < 60_000 ? "just now" : `${span(Date.now() - t)} ago`);
const stampOf = (t: number) => new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const clockOf = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const num = (x: number, digits = 1) => x.toLocaleString("en-GB", { maximumFractionDigits: digits });
/** The buttons of a switch; `attr` is the data- attribute its click handler reads. */
const press = (all: string, on: (b: HTMLElement) => boolean) => { for (const b of document.querySelectorAll<HTMLElement>(all)) b.setAttribute("aria-pressed", String(on(b))); };

const AWAY: Record<string, string> = { offline: "not answering", asleep: "asleep or turned off", unknown: "unknown" };
const away = (m: Machine) => (m.id === "vps" && m.state === "unknown" ? "measured through x270, which is asleep" : AWAY[m.state] ?? "");
/** The same in the narrow column of the table, with the time it is known from. */
const AWAY_SINCE: Record<string, string> = { offline: "not answering since", asleep: "asleep since", unknown: "not measured since" };
const DOT: Record<string, string> = { ok: "ok", offline: "bad" };

type Overview = {
  machines: Machine[]; usage: Usage; jobs: Job[]; attention: Alert[]; volumes: Volume[];
  backup: number | null; scanned: number; sites: { up: number; all: number; at: number }; at: number;
};
let now: Overview | null = null;
let ai: Ai | null = null;
let procs: Procs | null = null;
let usage: Usage = {};

// ---- Overview ----

function renderStats() {
  if (!now) return;
  const on = now.machines.filter((m) => m.state === "ok").length;
  const off = now.machines.filter((m) => m.state !== "ok");
  const used = now.volumes.reduce((a, v) => a + v.used, 0), all = now.volumes.reduce((a, v) => a + v.size, 0);
  const [free, unit] = size(all - used).split(" ");
  const runs = procs?.rows.filter((p) => p.status === "beží").length;
  const failed = procs?.rows.filter((p) => p.status === "chyba").length ?? 0;
  const days = ai?.tokens?.days.slice(-7) ?? [];
  const today = days.at(-1);
  const top = Math.max(1, ...days.map(fresh));
  const [, tok, word] = /^([\d.,]+)(.*)$/.exec(today ? big(fresh(today)) : "") ?? ["", "–", ""];
  paint("stats", [
    stat({ icon: "stroj", name: "Machines", big: String(on), unit: `/ ${now.machines.length}`, sub: off.length ? `${off.map((m) => m.id).join(", ")}: ${off.length === 1 ? away(off[0]!) : "no answer"}` : "all of them answer",
      right: `<span class="ticks">${now.machines.map((m) => `<i class="${DOT[m.state] ?? ""}"></i>`).join("")}</span>` }),
    stat({ icon: "proces", name: "Processes", big: runs === undefined ? "–" : String(runs), unit: procs ? `/ ${procs.rows.length}` : "", sub: procs ? `running, ${failed || "none"} failed` : "loading", right: procs ? ring(runs! / (procs.rows.length || 1), "ok") : "" }),
    stat({ icon: "disk", name: "Free space", big: free ?? "–", unit, sub: `of ${size(all)} on all disks`, right: ring(all ? used / all : 0) }),
    stat({ icon: "tokeny", name: "Tokens today", big: tok!, unit: word, sub: today ? plural(today.sessions, "session") : "loading",
      right: days.length ? `<span class="ticks bars7">${days.map((d) => `<i style="height:${Math.max(6, Math.round((fresh(d) / top) * 100))}%"></i>`).join("")}</span>` : "" }),
  ].join(""));
}

/** The newest minute anyone was measured in: the running one has no sample yet. */
const lastMinute = () => Math.max(Math.floor(now!.at / 60_000) - 2, ...now!.machines.map((m) => m.hour.at(-1)?.[0] ?? 0));

// The last hour of one machine, a pair of bars for each minute: the highest CPU and RAM in it.
let shown = "asus";
try { shown = localStorage.getItem("graf") ?? shown; } catch { /* a private window */ }
function renderChart() {
  const m = now?.machines.find((x) => x.id === shown) ?? now?.machines[0];
  if (!m || !now) return;
  const last = lastMinute(), by = new Map(m.hour.map((r) => [r[0], r]));
  const mem = m.mem?.[1] ?? 0;
  const rows = Array.from({ length: 60 }, (_, i) => by.get(last - 59 + i));
  const top = rows.reduce<[number, number | null, number] | undefined>((a, r) => (r && (r[1] ?? -1) > (a?.[1] ?? -1) ? r : a), undefined);
  const bars = rows.map((r, i) => `<span title="${r ? esc(`${clockOf(r[0] * 60_000)}: CPU ${r[1] === null ? "–" : `${num(r[1], 0)}%`}, RAM ${gb(r[2])} GB`) : `${clockOf((last - 59 + i) * 60_000)}: not measured`}"><i style="height:${r?.[1] ?? 0}%"></i><i style="height:${r && mem ? (r[2] / mem) * 100 : 0}%"></i></span>`).join("");
  const p = m.peak;
  paint("chart", `<div class="tools"><h2>Load</h2><div class="seg" role="group" aria-label="Machine">${now.machines.map((x) => `<button type="button" data-chart="${x.id}" aria-pressed="${x === m}">${esc(x.id)}</button>`).join("")}</div></div>
    <p class="legend"><span class="g">CPU <b>${m.state !== "ok" || m.cpu === null ? "–" : `${num(m.cpu, 0)}%`}</b></span><span class="b">RAM <b>${m.state !== "ok" || !m.mem ? "–" : `${gb(m.mem[0])} GB`}</b></span></p>
    <div class="pairs" role="img" aria-label="CPU and RAM of ${esc(m.id)} in each minute of the last hour${top ? `, CPU at most ${num(top[1]!, 0)}% at ${clockOf(top[0] * 60_000)}` : ""}">${bars}</div>
    <p class="ends"><span>an hour ago</span><span>${top ? `peak ${num(top[1]!, 0)}% at ${clockOf(top[0] * 60_000)}` : "not measured in the last hour"}</span><span>now</span></p>
    <p class="legend small">${p ? `24 h peak <span class="g">CPU <b>${p.cpu ? `${num(p.cpu.value, 0)}%` : "–"}</b></span><span class="b">RAM <b>${p.mem ? `${gb(p.mem.value)} GB` : "–"}</b></span>` : ""}</p>
    <p class="foot"><span>${esc(m.id)}, ${esc(m.about)}</span><span>${m.state !== "ok" ? esc(away(m)) : m.temp ? `${Math.round(m.temp)} °C` : ""}</span></p>`);
}
$("#chart").addEventListener("click", (e) => {
  const id = (e.target as Element).closest<HTMLElement>("[data-chart]")?.dataset.chart;
  if (!id) return;
  shown = id;
  try { localStorage.setItem("graf", id); } catch { /* a private window */ }
  renderChart();
});

// A disk leads to what fills it, everything else to its part of this page.
const SCANNED = new Set(["asus", "dell", "e540", "hp", "x270"]);
function alertRow(a: Alert) {
  const disk = a.to === "h-ulozisko" || a.to.startsWith("f-");
  const icon: Line = disk ? "disk" : a.to === "h-ai" ? "proxy" : a.to === "h-stroje" ? "stroj" : "proces";
  const href = disk ? `/stroje/disky${SCANNED.has(a.machine) ? `#${a.machine}` : ""}` : `#${a.to}`;
  return `<li class="${a.level}"><a href="${esc(href)}">${line(icon)}<span>${esc(a.machine)}: ${esc(a.text)}${a.detail ? `<small>${esc(a.detail)}</small>` : ""}</span>${line("dalej")}</a></li>`;
}

function jobRow(j: Job, threads: number) {
  const part = j.cpu / (threads * 100);
  return `<li>${line("uloha")}<b>${esc(j.name)}</b><span class="mono">running ${j.seconds < 60 ? `${j.seconds} s` : since(j.seconds)}</span>${gauge(part, "ok")}<span class="mono v">CPU ${percent(part)}, RAM ${gb(j.mem)} GB</span></li>`;
}

function renderServices() {
  if (!now) return;
  const row = (icon: Line, name: string, href: string, state: [cls: string, text: string], big: string, unit: string, link: string, at: number | null) =>
    `<li><a href="${href}">${line(icon)}<b>${name}</b><span class="state ${state[0]}">${esc(state[1])}</span><span><strong>${esc(big)}</strong> ${esc(unit)}</span><span class="go">${link}</span><span class="mono v">${at ? ago(at) : ""}</span>${line("dalej")}</a></li>`;
  const { sites, backup, scanned } = now;
  const p = ai?.proxy, t = ai?.tokens;
  const good = p?.accounts.filter((a) => a.state === "ok").length ?? 0;
  const week = t?.windows["7"];
  const late = backup === null || now.at - backup > 36 * 3_600_000;
  paint("services", [
    row("web", "Websites", "#weby", !sites.all ? ["", "not measured"] : sites.up === sites.all ? ["ok", "healthy"] : ["bad", "outage"], `${sites.up} / ${sites.all}`, "online", "Uptime", sites.at),
    row("proxy", "Proxy", "#proxy", !p ? ["", "unknown"] : !p.reachable ? ["bad", "down"] : good < p.accounts.length ? ["some", "account trouble"] : ["ok", "healthy"], p ? `${good} / ${p.accounts.length}` : "–", "accounts healthy", "Accounts and limits", ai?.at ?? null),
    row("tokeny", "Tokens", "#tokeny", week ? ["ok", "collecting"] : ["", "loading"], week ? big(fresh(week)) : "–", "in 7 days", "Models and projects", t ? Math.max(0, ...t.sources.map((s) => s.at)) : null),
    row("disk", "Storage", "/stroje/disky", scanned ? ["ok", "scanned"] : ["", "not scanned"], size(now.volumes.reduce((a, v) => a + v.used, 0)), "used", "Files and folders", scanned),
    row("zaloha", "Web backup", "#p-hp", late ? ["bad", backup === null ? "missing" : "late"] : ["ok", "healthy"], backup === null ? "–" : stampOf(backup), "last one", "Processes on hp", backup),
  ].join(""));
}

// ---- Load ----

let view = "teraz";
function renderMachines() {
  if (!now) return;
  const HEAD: Record<string, string[]> = {
    teraz: ["Machine", "CPU", "RAM", "Storage", "Temperature"],
    maxima: ["Machine", "CPU peak", "When", "RAM peak", "When"],
    system: ["Machine", "System", "CPU", "Uptime", "Load", "Battery"],
  };
  const rows = now.machines.map((m) => {
    const name = `<th scope="row">${plate(m.id)}<span><b>${esc(m.id)}</b><small class="${DOT[m.state] ?? ""}">${m.state === "ok" ? esc(m.about) : m.seen ? `${AWAY_SINCE[m.state]} ${stampOf(m.seen)}` : esc(away(m))}</small></span></th>`;
    const p = m.peak, ok = m.state === "ok";
    const bar = (x: number | null, cls: string, text: string) => `<td>${text}${gauge(x, cls)}</td>`;
    const mine = now!.volumes.filter((v) => v.machine === m.id && !v.own);
    const used = mine.reduce((a, v) => a + v.used, 0), all = mine.reduce((a, v) => a + v.size, 0);
    const worst = mine.map((v) => diskLevel(m.id, v.used, v.size)).sort((a, b) => "bad some ok".indexOf(a) - "bad some ok".indexOf(b))[0] ?? "";
    const none = `<td class="none">–</td>`;
    const disk = all ? bar(used / all, worst, `${size(used)} <small>of ${size(all)}</small>`) : none;
    const cells = view === "teraz"
      ? (ok ? bar(m.cpu === null ? null : m.cpu / 100, level(m.cpu === null ? null : m.cpu / 100), m.cpu === null ? "–" : `${num(m.cpu, 0)}%`) + (m.mem ? bar(m.mem[0] / m.mem[1], level(m.mem[0] / m.mem[1]), `${gb(m.mem[0])} GB <small>of ${gb(m.mem[1])} GB</small>`) : none) : none + none) + disk + (ok && m.temp ? `<td>${Math.round(m.temp)} °C</td>` : none)
      : view === "maxima"
        ? (p?.cpu ? `${bar(p.cpu.value / 100, level(p.cpu.value / 100), `${num(p.cpu.value)}%`)}<td>${stampOf(p.cpu.at)}</td>` : none + none) + (p?.mem && m.mem ? `${bar(p.mem.value / m.mem[1], level(p.mem.value / m.mem[1]), `${gb(p.mem.value)} GB`)}<td>${stampOf(p.mem.at)}</td>` : none + none)
        : `<td>${esc(m.os ?? "–")}</td><td class="wide">${esc((m.cpu_model ?? "–").replace(/\((R|TM)\)/g, "").replace(/\bCPU\b|@.*$/g, "").replace(/\s+/g, " ").trim())}${m.threads ? ` <small>${plural(m.threads, "thread")}</small>` : ""}</td>${ok ? `<td>${since(m.uptime)}</td><td>${m.load ? num(m.load[0]) : "–"}</td>` : none + none}<td>${ok && m.battery ? `${m.battery.percent}%` : "–"}</td>`;
    return `<tr class="${ok ? "" : "off"}">${name}${cells}</tr>`;
  }).join("");
  paint("machines", `<table class="machines v-${view}"><thead><tr>${HEAD[view]!.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>`);
}
$("#views").addEventListener("click", (e) => {
  const v = (e.target as Element).closest<HTMLElement>("[data-view]")?.dataset.view;
  if (!v) return;
  view = v;
  press("#views [data-view]", (b) => b.dataset.view === v);
  renderMachines();
});

const heatOf = (cpu: number) => (cpu >= 70 ? 3 : cpu >= 35 ? 2 : cpu >= 10 ? 1 : 0);
function renderHeat() {
  if (!now) return;
  const last = lastMinute();
  paint("heat", `<div class="heat head"><span>Machine</span><span class="ends"><span>an hour ago</span><span>30 min ago</span><span>now</span></span><span class="v">Now</span></div>${now.machines.map((m) => {
    const by = new Map(m.hour.map((r) => [r[0], r[1]]));
    const cells = Array.from({ length: 60 }, (_, i) => {
      const at = last - 59 + i, cpu = by.get(at);
      return `<i class="${cpu === undefined || cpu === null ? "" : `h${heatOf(cpu)}`}" title="${clockOf(at * 60_000)}: ${cpu === undefined || cpu === null ? "not measured" : `${num(cpu, 0)}%`}"></i>`;
    }).join("");
    return `<div class="heat"><span>${emblem(m.id)}${esc(m.id)}</span><span class="cells">${cells}</span><span class="v mono">${m.state === "ok" && m.cpu !== null ? `${num(m.cpu, 0)}%` : "–"}</span></div>`;
  }).join("")}`);
}

// ---- Processes (their states are the collector's own Slovak words, see ../words.ts) ----

const KINDS: Record<string, string> = { systemd: "systemd", cron: "cron", t3: "T3", hermes: "Hermes", docker: "container" };
const GROUPS = [
  { key: "chyba", title: "Failed", dot: "bad", heads: ["Last run", "State"] },
  { key: "beží", title: "Running now", dot: "ok", heads: ["CPU", "RAM", "Running for"] },
  { key: "naplánované", title: "Scheduled", dot: "next", heads: ["When", "Next run", "Last time"] },
  { key: "vypnuté", title: "Off and finished", dot: "", heads: ["When", "Last run"] },
] as const;
const groupOf = (p: Proc) => (GROUPS.some((g) => g.key === p.status) ? p.status : "vypnuté");
const known = (v: string) => v !== "" && v !== "neznáme" && v !== "n/a";
const time = (v: string) => {
  const t = v && !v.startsWith("0001-") ? new Date(v).getTime() : NaN;
  return Number.isNaN(t) ? null : t;
};
const stamp = (v: string) => {
  const t = time(v);
  return t === null ? "" : new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
function span(ms: number) {
  const m = Math.round(Math.abs(ms) / 60_000);
  return m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
}
function relative(v: string) {
  const t = time(v);
  if (t === null) return "";
  const d = t - Date.now();
  return Math.abs(d) < 60_000 ? (d > 0 ? "in a moment" : "just now") : d > 0 ? `in ${span(d)}` : `${span(d)} ago`;
}
const mb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toLocaleString("en-GB", { maximumFractionDigits: 1 })} GB` : `${Math.round(b / 1e6)} MB`);

// T3 keeps its schedule as JSON; the others are already words.
function when(p: Proc) {
  if (p.kind !== "t3") return schedule(p.schedule);
  try {
    const s = JSON.parse(p.schedule) as { type: string; weekdays?: number[]; timeOfDay?: string; everyMs?: number; runAt?: string };
    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    if (s.type === "fixed_time") return `${s.weekdays?.length ? s.weekdays.map((n) => days[n]).join(", ") : "daily"} at ${s.timeOfDay ?? ""}`;
    if (s.type === "interval" && s.everyMs) return `every ${s.everyMs / 60_000} min`;
    if (s.type === "once" && s.runAt) return `once ${stamp(s.runAt)}`;
  } catch {}
  return p.schedule;
}

function details(p: Proc) {
  const rows: [string, string][] = [];
  const add = (k: string, v: string) => { if (known(v)) rows.push([k, v]); };
  add("Technical name", p.technical !== p.name ? p.technical : "");
  if (p.purpose !== p.name && !/^Pravidelná úloha|^Plánovaná úloha/.test(p.purpose)) add("Purpose", p.purpose);
  add("Schedule", when(p));
  add("Next run", stamp(p.next_run));
  add("Last run", [stamp(p.last_run), known(p.last_status) ? english(p.last_status) : ""].filter(Boolean).join(", "));
  add("Running since", stamp(p.started));
  if (p.ai === "áno" || p.ai === "spúšťa") add(p.ai === "spúšťa" ? "Starts an AI" : "AI", [p.model, p.provider, p.subscription].filter(known).map(english).join(", ") || "yes");
  add("File", p.path);
  add("Command", p.command !== p.technical ? p.command : "");
  return `<dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`;
}

function procRow(p: Proc, group: string) {
  const cells =
    group === "chyba" ? [stamp(p.last_run), "failed"]
    : group === "beží" ? ["", "", relative(p.started).replace(/ ago$/, "")]
    : group === "naplánované" ? [when(p), relative(p.next_run), p.last_status === "chyba" ? "failed last time" : ""]
    : [when(p), stamp(p.last_run)];
  const live = group === "beží" ? ` data-live="${esc(p.id)}"` : "";
  return `<details class="proc"${live} data-id="${esc(p.id)}"><summary><span class="pname"><b>${esc(p.name)}</b><small>${esc(KINDS[p.kind] ?? p.kind)}</small></span>${cells.map((c, i) => `<span class="c${i}${group === "chyba" && i === 1 ? " bad" : ""}">${esc(c)}</span>`).join("")}</summary>${details(p)}</details>`;
}

// Open rows survive a refresh and a reload of the page (until the tab closes).
function opened() {
  try {
    const ids: unknown = JSON.parse(sessionStorage.getItem("procs-open") ?? "[]");
    return new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set<string>();
  }
}
$("#procs").addEventListener("toggle", (e) => {
  const d = e.target as HTMLDetailsElement, id = d.dataset.id;
  if (!id) return;
  const set = opened();
  if (d.open) set.add(id); else set.delete(id);
  sessionStorage.setItem("procs-open", JSON.stringify([...set]));
}, true);

function renderProcs() {
  if (!procs) return;
  const root = $("#procs");
  const open = opened();
  const of = (key: string) => procs!.rows.filter((p) => groupOf(p) === key).length;
  const failing = of("chyba"), all = procs.rows.length, hosts = ORDER_IDS.filter((id) => procs!.rows.some((p) => p.device === id));
  paint("procs-stats", [
    stat({ icon: "proces", name: "Running now", big: String(of("beží")), unit: `/ ${all}`, sub: "processes on all machines", right: ring(of("beží") / (all || 1), "ok") }),
    stat({ icon: "obnov", name: "Scheduled", big: String(of("naplánované")), sub: "will start by themselves", right: ring(of("naplánované") / (all || 1)) }),
    stat({ icon: failing ? "pozor" : "dobre", name: "Failed", big: String(failing), sub: failing ? "at the top of their machine" : "nothing failed", bad: failing > 0 }),
    stat({ icon: "stroj", name: "Machines", big: String(hosts.length - procs.offline.length), unit: `/ ${hosts.length}`, sub: procs.offline.length ? `${procs.offline.join(", ")}: older list` : "all lists are fresh", right: `<span class="ticks">${hosts.map((id) => `<i class="${procs!.offline.includes(id) ? "" : "ok"}"></i>`).join("")}</span>` }),
  ].join(""));
  paint("procs-nav", hosts.map((id) => `<a href="#p-${id}">${id}</a>`).join(""));
  $("#procs-sum").textContent = `List from the collector on asus, refreshed at ${new Date(procs.at).toLocaleTimeString("en-GB")}. Click a row to unfold it, Ctrl+F finds folded rows too.`;
  root.innerHTML = ORDER_IDS.map((id) => {
    const mine = procs!.rows.filter((p) => p.device === id);
    if (!mine.length && !procs!.offline.includes(id)) return "";
    const groups = GROUPS.map((g) => {
      const list = mine.filter((p) => groupOf(p) === g.key);
      if (g.key === "beží") list.sort((a, b) => (usage[b.id]?.mem ?? 0) - (usage[a.id]?.mem ?? 0));
      if (g.key === "naplánované") list.sort((a, b) => (time(a.next_run) ?? Infinity) - (time(b.next_run) ?? Infinity));
      if (!list.length) return "";
      const rows = list.map((p) => procRow(p, g.key)).join("");
      const head = `<h4 class="${g.dot}"><span>${esc(g.title)} <span class="n">${list.length}</span></span>${g.heads.map((h, i) => `<span class="c${i}">${h}</span>`).join("")}</h4>`;
      return g.key === "vypnuté"
        ? `<details class="rest" data-id="rest-${id}"><summary>${head}</summary>${rows}</details>`
        : `${head}${rows}`;
    }).join("");
    const bad = mine.filter((p) => p.status === "chyba").length;
    const note = procs!.offline.includes(id) ? `<p class="hint">The collector cannot reach it now, the list is from the last connection.</p>` : "";
    return `<section class="host" id="p-${id}"><h3>${plate(id)}<span><b>${esc(id)}</b><small>${plural(mine.length, "process", "processes")}${bad ? `, <em class="bad">${bad} failed</em>` : ""}</small></span></h3>${note}${groups}</section>`;
  }).join("");
  for (const d of root.querySelectorAll<HTMLDetailsElement>("details")) if (open.has(d.dataset.id ?? "")) d.open = true;
  paintUsage();
  renderStats();
}

// Live numbers go into the rows that are already there, so an open row stays open.
function paintUsage() {
  for (const row of document.querySelectorAll<HTMLElement>("[data-live]")) {
    const u = usage[row.dataset.live ?? ""];
    const [cpu, mem] = row.querySelectorAll<HTMLElement>(".c0, .c1");
    // Some running entries have no process of their own (an applied firewall rule), so there is nothing to measure.
    row.title = u ? "" : "The collector has no live numbers for this one, for example a rule without a process of its own.";
    if (cpu) cpu.textContent = u ? `${u.cpu.toLocaleString("en-GB", { maximumFractionDigits: 1 })}%` : "–";
    if (mem) mem.textContent = u ? mb(u.mem) : "–";
  }
}

let procTimer: ReturnType<typeof setTimeout> | undefined;

async function refreshProcs() {
  clearTimeout(procTimer);
  try {
    const res = await fetch("/stroje/procesy", { cache: "no-store" });
    if (res.status === 401 || res.status === 403) { location.reload(); return; }
    if (!res.ok) throw new Error(String(res.status));
    procs = (await res.json()) as Procs;
    renderProcs();
  } catch {
    $("#procs-sum").textContent = procs ? "The processes could not be refreshed, this is the last list." : "The processes could not be loaded, trying again.";
  }
  if (document.visibilityState === "visible") procTimer = setTimeout(refreshProcs, 60_000);
}

let timer: ReturnType<typeof setTimeout> | undefined;

async function refresh() {
  clearTimeout(timer);
  try {
    now = await getJson<Overview>("/stroje/api");
    renderStats();
    renderChart();
    renderServices();
    renderMachines();
    renderHeat();
    paint("alerts", now.attention.map(alertRow).join("") || `<li class="calm">${line("dobre")}<span>Everything is fine</span></li>`);
    $("#alerts-n").textContent = String(now.attention.length || "");
    const threads = now.machines.find((m) => m.id === "asus")?.threads ?? 1;
    $<HTMLElement>("#jobs").hidden = !now.jobs.length;
    paint("jobs", now.jobs.map((j) => jobRow(j, threads)).join(""));
    usage = now.usage ?? {};
    paintUsage();
    live(true, "Live", now.at);
  } catch {
    live(false, "No answer from the collector");
    if (!now) paint("chart", `<p class="hint">The load could not be loaded, trying again.</p>`);
    paint("alerts", `<li class="bad"><a href="#zataz">${line("pozor")}<span>The collector on asus does not answer<small>the state of the machines is unknown, these are the last numbers</small></span>${line("dalej")}</a></li>`);
    $("#alerts-n").textContent = "";
    $<HTMLElement>("#jobs").hidden = true; // what ran a while ago is not running "right now"
  }
  if (document.visibilityState === "visible") timer = setTimeout(refresh, 5_000);
}

// ---- Tokens and proxy ----

const big = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toLocaleString("en-GB", { maximumFractionDigits: 1 })}B`
  : n >= 1e6 ? `${(n / 1e6).toLocaleString("en-GB", { maximumFractionDigits: n < 1e7 ? 1 : 0 })}M`
  : n >= 1e3 ? `${Math.round(n / 1e3)}K`
  : String(n);
const sessions = (n: number) => plural(n, "session");
const dayName = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

// claude-opus-5-5 → Opus 5.5, gpt-6.2-sol → Sol 6.2
function modelName(id: string) {
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-|$)/.exec(id);
  if (claude) return `${cap(claude[1]!)} ${claude[2]}${claude[3] ? `.${claude[3]}` : ""}`;
  const gpt = /^gpt-([\d.]+)-([a-z]+)$/.exec(id);
  return gpt ? `${cap(gpt[2]!)} ${gpt[1]}` : english(id);
}

const STATE: Record<string, [string, string]> = {
  ok: ["ok", "healthy"], limit: ["some", "at its limit"], chyba: ["bad", "error"], expirovaný: ["bad", "needs a login"], vypnutý: ["", "turned off"],
};
const windowName = (s: number) => (s >= 86400 ? (s === 604800 ? "Weekly" : `${Math.round(s / 86400)}-day`) : `${Math.round(s / 3600)}-hour`);

function renderProxy() {
  const p = ai?.proxy;
  const [cls, word] = !p ? ["", "unknown"] : p.reachable ? ["ok", "running"] : ["bad", "down"];
  const all = p?.accounts ?? [];
  const sum = (k: "requests" | "failed") => all.reduce((a, x) => a + x[k], 0);
  const box = (name: string, value: string, sub: string, c = "") => `<div><h3>${name}</h3><p class="big ${c}">${esc(value)}</p><p class="sub">${esc(sub)}</p></div>`;
  paint("h-ai", `<div class="strip">${box("CLIProxyAPI", word, !p ? "the collector sent no state" : p.reachable ? "on asus" : p.service ? `the service runs, but ${english(p.problem || "neodpovedá")}` : "the service is not running", cls)}${box("Accounts", p ? `${all.filter((a) => a.state === "ok").length} / ${all.length}` : "–", "healthy")}${box("Requests", sum("requests").toLocaleString("en-GB"), "in the last 3 hours")}${box("Failed", sum("failed").toLocaleString("en-GB"), "in the last 3 hours", sum("failed") > sum("requests") / 10 ? "bad" : "")}</div>`);
  paint("accounts", `<h2>Accounts</h2>${all.length ? `<ul class="rows accounts">${all.map((a) => {
    const [dot, text] = STATE[a.state] ?? ["bad", a.state];
    const limits = a.limits.map((l) => `<div><span>${esc(windowName(l.window_s))} limit</span>${gauge(l.used, level(l.used))}<span class="mono">${percent(l.used)}${l.resets_at ? `, resets ${stampOf(l.resets_at * 1000)}` : ""}</span></div>`).join("");
    return `<li><span class="disc ${dot}">${line("proxy")}</span><span class="name"><b>${esc(a.provider)}</b><small>${esc(a.account)}</small></span><span class="name"><b>${a.requests.toLocaleString("en-GB")}</b><small>${a.failed ? `requests, ${a.failed} failed` : "requests, none failed"}</small></span><div class="limits">${limits || `<small>The proxy does not know this limit yet.</small>`}</div><span class="state ${dot}">${esc(text)}</span></li>`;
  }).join("")}</ul>` : `<p class="hint">${p?.reachable ? "No account is signed in to the proxy." : "The accounts are unknown right now."}</p>`}`);
}

let span7 = true;
const fresh = (d: { fresh: number; output: number }) => d.fresh + d.output;
const SERIES = ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"];

function shares(title: string, rows: Share[], name: (s: string) => string = english) {
  const max = Math.max(1, ...rows.map((r) => r[1])), sum = rows.reduce((a, r) => a + r[1], 0) || 1;
  return `<section><h3>${title}</h3><ul>${rows.map(([n, t, s], i) => `<li class="${ORDER_IDS.includes(n) ? `m-${n}` : SERIES[i] ?? "s0"}"><span class="name" title="${esc(name(n))}">${esc(name(n))}</span><small>${s === null ? "" : sessions(s)}</small><b>${big(t)}</b><span class="v">${t / sum < 0.01 ? "<1%" : percent(t / sum)}</span>${gauge(t / max)}</li>`).join("")}</ul></section>`;
}

// The axis ends on a round number at or above the highest day, in four steps.
function axis(max: number) {
  const step = [1, 2, 2.5, 5, 10].map((k) => k * 10 ** Math.floor(Math.log10(max / 4))).find((x) => x * 4 >= max)!;
  return [4, 3, 2, 1, 0].map((i) => i * step);
}

function renderTokens() {
  const tokens = ai?.tokens;
  if (!ai) return;
  if (!tokens) return paint("tokens", `<p class="hint">The usage is being counted for the first time, it takes a few minutes.</p>`);
  const w = tokens.windows[span7 ? "7" : "30"];
  const days = tokens.days.slice(span7 ? -7 : -30);
  const before = span7 ? tokens.days.slice(-14, -7) : [];
  const last = days.length - 1;
  // Compared with the seven days before; over 30 days nothing older is kept.
  const change = (of: (d: (typeof days)[number]) => number) => {
    const old = before.reduce((a, d) => a + of(d), 0), cur = days.reduce((a, d) => a + of(d), 0);
    return before.length === 7 && old ? `${cur >= old ? "↑" : "↓"} ${percent(Math.abs(cur / old - 1))} vs the week before` : "";
  };
  const box = (name: string, value: string, sub: string) => `<div class="stat"><h3>${name}</h3><p class="big">${value}</p><p class="sub up">${sub}</p></div>`;
  const lines = axis(Math.max(4, ...days.map(fresh))), top = lines[0]!;
  const date = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const h = (n: number) => Math.round((n / top) * 1000) / 10;
  const named = (i: number) => span7 || (last - i) % 5 === 0;
  const old = tokens.sources.filter((s) => !s.ok).map((s) => `${s.machine} last read ${stampOf(s.at)}`);
  const range = days.length ? `${date(days[0]!.day)} – ${date(days[last]!.day)}` : "";
  const open = $("#tokens details")?.hasAttribute("open");
  paint("tokens", `<div class="stats">${box("New tokens", big(fresh(w)), change(fresh))}${box("Of that output", big(w.output), change((d) => d.output))}${box("Read from cache", big(w.cached), change((d) => d.cached))}${box("Sessions", w.sessions.toLocaleString("en-GB"), "")}</div>
    <section aria-labelledby="h-dni"><div class="tools"><h2 id="h-dni">New tokens by day</h2><p class="readout" id="readout"></p></div>
    <div class="days-chart" role="img" aria-label="New tokens by day, the numbers are in the table below."><div class="grid">${lines.map((n) => `<span>${n ? big(n) : "0"}</span>`).join("")}</div><div class="columns${span7 ? "" : " many"}">${days.map((d, i) => `<div data-i="${i}"${i === last ? ` class="today"` : ""}><i class="out" style="height:${h(d.output)}%"></i><i class="in" style="height:${h(d.fresh)}%"></i><span>${named(i) ? esc(date(d.day)) : ""}</span></div>`).join("")}</div></div>
    <p class="keys"><span class="s1">input</span><span class="s2">output</span><span class="hatch">today is not over yet</span></p></section>
    <section class="split"><h2>${range} <small class="mono">${big(fresh(w))} new tokens</small></h2>
    <div class="shares">${shares("Models", w.model, modelName)}${shares("Projects", w.project)}${shares("Machines", w.machine)}</div></section>
    <details class="more"${open ? " open" : ""}><summary>${line("dalej")}By day in a table</summary><table><thead><tr><th>Day</th><th>New</th><th>Output</th><th>From cache</th><th>Sessions</th></tr></thead><tbody>${[...days].reverse().map((d) => `<tr><td>${esc(dayName(d.day))}</td><td>${big(fresh(d))}</td><td>${big(d.output)}</td><td>${big(d.cached)}</td><td>${d.sessions}</td></tr>`).join("")}</tbody></table></details>
    <p class="hint">New means input and output without what is read again from the cache. Counted from the Claude Code and Codex sessions on ${esc(tokens.sources.map((s) => s.machine).sort().join(", "))}, also outside the proxy.${ai.missing.length ? ` Missing: ${esc(ai.missing.join(", "))}, the collector has not reached it yet.` : ""}${old.length ? ` Older numbers: ${esc(old.join(", "))}.` : ""} OpenCode, Antigravity and claude.ai are not included. A session that ran over several days is in the chart on each of them.</p>`);
  readout(last);
}
function readout(i: number) {
  const d = ai?.tokens?.days.slice(span7 ? -7 : -30)[i];
  if (!d) return;
  $("#readout").textContent = `${dayName(d.day)}: ${big(d.fresh)} input, ${big(d.output)} output, ${sessions(d.sessions)}`;
  for (const b of document.querySelectorAll<HTMLElement>("#tokens [data-i]")) b.classList.toggle("on", b.dataset.i === String(i));
}
for (const type of ["pointerover", "click"]) $("#tokens").addEventListener(type, (e) => {
  const i = (e.target as Element).closest<HTMLElement>("[data-i]")?.dataset.i;
  if (i) readout(Number(i));
});
for (const b of document.querySelectorAll<HTMLElement>("[data-days]")) b.addEventListener("click", () => {
  span7 = b.dataset.days === "7";
  press("[data-days]", (x) => x === b);
  renderTokens();
});

let aiTimer: ReturnType<typeof setTimeout> | undefined;
async function refreshAi() {
  clearTimeout(aiTimer);
  try {
    ai = await getJson<Ai>("/stroje/ai");
    renderProxy();
    renderTokens();
    renderStats();
    renderServices();
  } catch {
    if (!ai) for (const id of ["tokens", "accounts"]) paint(id, `<p class="hint">Could not be loaded, trying again.</p>`);
  }
  if (document.visibilityState === "visible") aiTimer = setTimeout(refreshAi, 60_000);
}

// ---- Parts: the address after # names a part, or a heading inside one (the links of what needs attention) ----

function part() {
  const hash = decodeURIComponent(location.hash.slice(1)) || "prehlad";
  const id = hash === "ai" ? "tokeny" : hash; // its name until January 2027
  const target = document.getElementById(id);
  const tabs = [...document.querySelectorAll<HTMLElement>("[data-tab]")];
  const tab = tabs.find((t) => t.dataset.tab === id) ?? target?.closest<HTMLElement>("[data-tab]") ?? tabs[0]!;
  for (const t of tabs) t.hidden = t !== tab;
  for (const a of document.querySelectorAll<HTMLElement>("#tabs a")) {
    const on = a.dataset.part === tab.dataset.tab;
    if (on) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
    if (on) $("#title").textContent = a.dataset.title ?? "";
  }
  showPart();
  if (target && target !== tab) target.scrollIntoView();
  else window.scrollTo(0, 0);
}
window.addEventListener("hashchange", part);
part();

function all() {
  void refresh();
  void refreshProcs();
  void refreshAi();
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") all(); });
// The websites come with the page, so there the button loads it again.
$("#reload").addEventListener("click", () => (location.hash === "#weby" ? location.reload() : all()));
all();
