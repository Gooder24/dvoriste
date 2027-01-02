// /stroje/zive: what needs attention, then one tile per machine, refreshed every 5 s while the tab is visible, and below them every process of each
// machine (failures, what runs now with live CPU and RAM, what runs later, then the folded rest), refreshed every minute.
// Ctrl+F finds folded rows too. Last CLIProxyAPI with the AI tokens, and all disks; what fills them is /stroje/disky.
import type { Ai, Share, Tokens } from "../ai.ts";
import { diskLevel, gb, type Alert } from "../attention.ts";
import type { Job, Machine, Usage } from "../machines.ts";
import type { Proc, Procs } from "../processes.ts";
import { $, esc, gauge, getJson, icon } from "./spolocne.ts";

const ORDER_IDS = ["asus", "dell", "e540", "hp", "x270", "vps"];

// Draws only what changed, so a refresh neither flickers nor takes the keyboard focus from a link.
const painted = new Map<string, string>();
function paint(id: string, html: string) {
  if (painted.get(id) === html) return;
  painted.set(id, html);
  const el = $<HTMLElement>(`#${id}`);
  const at = el.contains(document.activeElement) ? document.activeElement?.getAttribute("href") : null;
  el.innerHTML = html;
  if (at) el.querySelector<HTMLElement>(`[href="${CSS.escape(at)}"]`)?.focus();
}
const share = (pair: [number, number] | null) => (pair && pair[1] ? pair[0] / pair[1] : null);
const level = (x: number | null) => (x === null ? "" : x >= 0.9 ? "bad" : x >= 0.7 ? "some" : "ok");

function since(s: number | null) {
  if (s === null) return "–";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}

// CPU over the last ~6 minutes as a step line on the 11 px grid.
function spark(history: [number, number][]) {
  if (history.length < 2) return `<svg class="spark" viewBox="0 0 132 33" aria-hidden="true"></svg>`;
  const t0 = history[0]![0], t1 = history[history.length - 1]![0] || t0 + 1;
  const pts = history.map(([t, v]) => `${((t - t0) / (t1 - t0 || 1)) * 132},${33 - (Math.min(v, 100) / 100) * 31 - 1}`).join(" ");
  return `<svg class="spark" viewBox="0 0 132 33" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}"/></svg>`;
}

const stampOf = (t: number) => new Date(t).toLocaleString("sk-SK", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });

const meter = (label: string, bar: string, text: string) => `<div class="meter"><span class="k">${label}</span>${bar}<span class="v">${text}</span></div>`;

const AWAY: Record<string, string> = {
  offline: "Prehľad dvora ho teraz nedosiahne.",
  asleep: "Neaktívny, spí alebo je vypnutý.",
  unknown: "Jeho stav teraz nepoznám.",
};
const away = (m: Machine) => (m.id === "vps" && m.state === "unknown" ? "Meria sa cez x270, ktorý je teraz neaktívny." : AWAY[m.state]);

function tile(m: Machine) {
  if (m.state !== "ok") {
    return `<article class="machine off">${head(m)}<p class="hint">${esc(away(m))}${m.seen ? ` Naposledy odpovedal ${stampOf(m.seen)}.` : ""}</p></article>`;
  }
  const cpu = m.cpu === null ? null : m.cpu / 100;
  const mem = share(m.mem), disk = share(m.disk);
  const extra = [
    m.temp ? `${Math.round(m.temp)} °C` : null,
    m.load ? `záťaž ${m.load[0].toLocaleString("sk-SK")}${m.threads ? ` / ${m.threads}` : ""}` : null,
    `beží ${since(m.uptime)}`,
    m.battery ? `batéria ${m.battery.percent} %` : null,
  ].filter(Boolean).join(", ");
  const p = m.peak;
  // Until the collector has watched for a whole day the line says since when.
  const span = p && Date.now() - p.since < 23.5 * 3_600_000 ? `od ${stampOf(p.since)}` : "za 24\u00a0h";
  const cpuMax = p?.cpu ? `${Math.round(p.cpu.value)}\u00a0%` : null;
  const memMax = p?.mem ? `${gb(p.mem.value)}\u00a0GB` : null;
  const max = [cpuMax ? `CPU\u00a0${cpuMax}` : null, memMax ? `RAM\u00a0${memMax}` : null].filter(Boolean).join(", ");
  return `<article class="machine">
  ${head(m)}
  <div class="cpu"><span class="big ${level(cpu)}">${m.cpu === null ? "–" : `${Math.round(m.cpu)} %`}</span><span class="k">procesor</span>${spark(m.history)}${gauge(cpu, level(cpu), p?.cpu ? p.cpu.value / 100 : null, p?.cpu ? `Maximum ${span}: ${p.cpu.value.toLocaleString("sk-SK")} %, ${stampOf(p.cpu.at)}` : "")}</div>
  ${meter("RAM", gauge(mem, level(mem), p?.mem && m.mem ? p.mem.value / m.mem[1] : null, p?.mem ? `Maximum ${span}: ${memMax}, ${stampOf(p.mem.at)}` : ""), m.mem ? `${gb(m.mem[0])} / ${gb(m.mem[1])} GB` : "–")}
  ${meter("disk", gauge(disk, m.disk ? diskLevel(m.id, ...m.disk) : ""), m.disk ? `${gb(m.disk[0])} / ${gb(m.disk[1])} GB` : "–")}
  ${max ? `<p class="hint">max ${span}: ${max}</p>` : ""}
  <p class="hint">${esc(extra.replace(/(\d) (?=[\dhd°%/])/g, "$1\u00a0"))}</p>
</article>`;
}

function alertRow(a: Alert) {
  return `<li><a href="#${esc(a.to)}"><span class="dot ${a.level}" aria-hidden="true"></span><span class="who">${esc(a.machine)}</span><span><span class="what">${esc(a.text)}</span>${a.detail ? `<span class="sub">${esc(a.detail)}</span>` : ""}</span></a></li>`;
}
const CALM = `<li class="calm"><span class="dot ok" aria-hidden="true"></span>Všetko v poriadku</li>`;

function jobRow(j: Job) {
  return `<li><b>${esc(j.name)}</b><span>${j.cpu.toLocaleString("sk-SK", { maximumFractionDigits: 0 })} % CPU</span><span>${mb(j.mem)}</span><span>beží ${j.seconds < 60 ? `${j.seconds} s` : since(j.seconds)}</span></li>`;
}

// ---- Úložisko: every disk, the fullest first; a machine that zber/disky.ts measures leads to what fills it ----

const MEASURED = new Set(["asus", "dell", "e540", "hp", "x270"]);
function renderDisks(list: Machine[]) {
  const rows = list.flatMap((m) => [
    ...(m.disk ? [{ m, name: "", used: m.disk[0], size: m.disk[1] }] : []),
    ...(m.state === "ok" ? m.disks.map((d) => ({ m, ...d })) : []),
  ]).filter((d) => d.size > 0).sort((a, b) => b.used / b.size - a.used / a.size);
  const missing = list.filter((m) => !m.disk).map((m) => m.id);
  $("#disks-sum").textContent = `Od najplnejšieho.${missing.length ? ` Chýba ${missing.join(" a ")}: od reštartu zberača ešte neodpovedali.` : ""} Klik na stroj ukáže, čo ho plní.`;
  paint("disks", rows.map(({ m, name, used, size }) => {
    const note = name ? `disk ${name}` : m.state === "ok" ? "" : "posledný známy stav";
    const body = `${icon(m.id)}<span class="who">${esc(m.id)}${note ? `<span class="sub">${esc(note)}</span>` : ""}</span>${gauge(used / size, diskLevel(m.id, used, size))}<span class="v ${diskLevel(m.id, used, size)}">${Math.round((used / size) * 100)} %</span><span class="free">voľných ${gb(Math.max(0, size - used))} z ${gb(size)} GB</span>`;
    return !name && MEASURED.has(m.id) ? `<li><a href="/stroje/disky#${m.id}">${body}</a></li>` : `<li><div>${body}</div></li>`;
  }).join(""));
}

function head(m: Machine) {
  return `<h3>${icon(m.id)}<b>${esc(m.id)}</b><span class="sub">${esc(m.about)}</span></h3>`;
}

const KINDS: Record<string, string> = { systemd: "systemd", cron: "cron", t3: "T3", hermes: "Hermes", docker: "kontajner" };
const GROUPS = [
  { key: "chyba", title: "Chyby" },
  { key: "beží", title: "Beží teraz" },
  { key: "naplánované", title: "Spustí sa" },
  { key: "vypnuté", title: "Vypnuté a dokončené" },
] as const;
const groupOf = (p: Proc) => (GROUPS.some((g) => g.key === p.status) ? p.status : "vypnuté");
const known = (v: string) => v !== "" && v !== "neznáme" && v !== "n/a";
const time = (v: string) => {
  const t = v && !v.startsWith("0001-") ? new Date(v).getTime() : NaN;
  return Number.isNaN(t) ? null : t;
};
const stamp = (v: string) => {
  const t = time(v);
  return t === null ? "" : new Date(t).toLocaleString("sk-SK", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
};
function span(ms: number) {
  const m = Math.round(Math.abs(ms) / 60_000);
  return m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
}
function relative(v: string) {
  const t = time(v);
  if (t === null) return "";
  const d = t - Date.now();
  return Math.abs(d) < 60_000 ? (d > 0 ? "o chvíľu" : "práve teraz") : `${d > 0 ? "o" : "pred"} ${span(d)}`;
}
const mb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toLocaleString("sk-SK", { maximumFractionDigits: 1 })} GB` : `${Math.round(b / 1e6)} MB`);

// T3 keeps its schedule as JSON; the others are already words.
function when(p: Proc) {
  if (p.kind !== "t3") return p.schedule;
  try {
    const s = JSON.parse(p.schedule) as { type: string; weekdays?: number[]; timeOfDay?: string; everyMs?: number; runAt?: string };
    const days = ["ne", "po", "ut", "st", "št", "pi", "so"];
    if (s.type === "fixed_time") return `${s.weekdays?.length ? s.weekdays.map((n) => days[n]).join(", ") : "denne"} o ${s.timeOfDay ?? ""}`;
    if (s.type === "interval" && s.everyMs) return `každých ${s.everyMs / 60_000} min`;
    if (s.type === "once" && s.runAt) return `raz ${stamp(s.runAt)}`;
  } catch {}
  return p.schedule;
}

function details(p: Proc) {
  const rows: [string, string][] = [];
  const add = (k: string, v: string) => { if (known(v)) rows.push([k, v]); };
  add("Technický názov", p.technical !== p.name ? p.technical : "");
  if (p.purpose !== p.name && !/^Pravidelná úloha|^Plánovaná úloha/.test(p.purpose)) add("Účel", p.purpose);
  add("Spúšťanie", when(p));
  add("Ďalší beh", stamp(p.next_run));
  add("Posledný beh", [stamp(p.last_run), known(p.last_status) ? p.last_status : ""].filter(Boolean).join(", "));
  add("Beží od", stamp(p.started));
  if (p.ai === "áno" || p.ai === "spúšťa") add(p.ai === "spúšťa" ? "Spúšťa AI" : "AI", [p.model, p.provider, p.subscription].filter(known).join(", ") || "áno");
  add("Súbor", p.path);
  add("Príkaz", p.command !== p.technical ? p.command : "");
  return `<dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`;
}

function procRow(p: Proc, group: string) {
  const cells =
    group === "chyba" ? [stamp(p.last_run), "chyba"]
    : group === "beží" ? ["", "", relative(p.started).replace(/^pred /, "")]
    : group === "naplánované" ? [when(p), relative(p.next_run), p.last_status === "chyba" ? "naposledy chyba" : ""]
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

let procs: Procs | null = null;
let usage: Usage = {};

function renderProcs() {
  if (!procs) return;
  const root = $("#procs");
  const open = opened();
  const failing = procs.rows.filter((p) => p.status === "chyba").length;
  $("#procs-sum").textContent = `${procs.rows.length} procesov, ${failing ? `${failing} s chybou` : "žiadny s chybou"}. Zoznam zo zberača na asuse, obnovený ${new Date(procs.at).toLocaleTimeString("sk-SK")}. Riadok rozbalíš kliknutím, Ctrl+F nájde aj zbalené.`;
  root.innerHTML = ORDER_IDS.map((id) => {
    const mine = procs!.rows.filter((p) => p.device === id);
    if (!mine.length && !procs!.offline.includes(id)) return "";
    const groups = GROUPS.map((g) => {
      const list = mine.filter((p) => groupOf(p) === g.key);
      if (g.key === "beží") list.sort((a, b) => (usage[b.id]?.mem ?? 0) - (usage[a.id]?.mem ?? 0));
      if (g.key === "naplánované") list.sort((a, b) => (time(a.next_run) ?? Infinity) - (time(b.next_run) ?? Infinity));
      if (!list.length) return "";
      const rows = list.map((p) => procRow(p, g.key)).join("");
      const head = `<h4 class="g-${GROUPS.indexOf(g)}">${esc(g.title)} <span>${list.length}</span></h4>`;
      return g.key === "vypnuté"
        ? `<details class="rest" data-id="rest-${id}"><summary>${head}</summary>${rows}</details>`
        : `${head}${rows}`;
    }).join("");
    const bad = mine.filter((p) => p.status === "chyba").length;
    const note = procs!.offline.includes(id) ? `<p class="hint">Zberač ho teraz nedosiahne, zoznam je z posledného spojenia.</p>` : "";
    return `<section class="host" id="p-${id}"><h3>${icon(id)}<b>${esc(id)}</b><span class="sub">${mine.length} procesov${bad ? `, <em class="bad">${bad} s chybou</em>` : ""}</span></h3>${note}${groups}</section>`;
  }).join("");
  for (const d of root.querySelectorAll<HTMLDetailsElement>("details")) if (open.has(d.dataset.id ?? "")) d.open = true;
  paintUsage();
}

// Live numbers go into the rows that are already there, so an open row stays open.
function paintUsage() {
  for (const row of document.querySelectorAll<HTMLElement>("[data-live]")) {
    const u = usage[row.dataset.live ?? ""];
    const [cpu, mem] = row.querySelectorAll<HTMLElement>(".c0, .c1");
    // Some running entries have no process of their own (an applied firewall rule), so there is nothing to measure.
    row.title = u ? "" : "Pre túto položku zberač nemá živé čísla, napríklad pravidlo bez vlastného procesu.";
    if (cpu) cpu.textContent = u ? `${u.cpu.toLocaleString("sk-SK", { maximumFractionDigits: 1 })} %` : "–";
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
    $("#procs-sum").textContent = procs ? "Procesy sa teraz nepodarilo obnoviť, ukazujem posledný zoznam." : "Procesy sa nepodarilo načítať, skúšam znova.";
  }
  if (document.visibilityState === "visible") procTimer = setTimeout(refreshProcs, 60_000);
}

let timer: ReturnType<typeof setTimeout> | undefined;

async function refresh() {
  clearTimeout(timer);
  try {
    const res = await fetch("/stroje/api", { cache: "no-store" });
    if (res.status === 401 || res.status === 403) { location.reload(); return; }
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as { machines: Machine[]; usage: Usage; jobs: Job[]; attention: Alert[]; at: number };
    paint("alerts", data.attention.map(alertRow).join("") || CALM);
    $("#machines").innerHTML = data.machines.map(tile).join("");
    $<HTMLElement>("#jobs").hidden = !data.jobs.length;
    $("#jobs").innerHTML = data.jobs.length ? `<h3>Práve beží na asuse</h3><ul>${data.jobs.map(jobRow).join("")}</ul>` : "";
    renderDisks(data.machines);
    usage = data.usage ?? {};
    paintUsage();
    $("#stamp").textContent = `Obnovené ${new Date(data.at).toLocaleTimeString("sk-SK")}, každých 5 s, kým je stránka otvorená.`;
  } catch {
    paint("alerts", `<li class="calm"><span class="dot bad" aria-hidden="true"></span>Zberač na asuse neodpovedá, stav strojov teraz nepoznám</li>`);
    $<HTMLElement>("#jobs").hidden = true; // what ran a while ago is not running "right now"
    $("#stamp").textContent = "Zaťaženie sa nepodarilo načítať, skúšam znova.";
  }
  if (document.visibilityState === "visible") timer = setTimeout(refresh, 5_000);
}

// ---- AI a proxy ----

const big = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toLocaleString("sk-SK", { maximumFractionDigits: 1 })} mld.`
  : n >= 1e6 ? `${(n / 1e6).toLocaleString("sk-SK", { maximumFractionDigits: n < 1e7 ? 1 : 0 })} mil.`
  : n >= 1e3 ? `${Math.round(n / 1e3)} tis.`
  : String(n);
const sessions = (n: number) => `${n.toLocaleString("sk-SK")} ${n === 1 ? "relácia" : n >= 2 && n <= 4 ? "relácie" : "relácií"}`;
const dayName = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("sk-SK", { weekday: "short", day: "numeric", month: "numeric" });

// claude-opus-5-5 → Opus 5.5, gpt-6.2-sol → Sol 6.2
function modelName(id: string) {
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-|$)/.exec(id);
  if (claude) return `${cap(claude[1]!)} ${claude[2]}${claude[3] ? `.${claude[3]}` : ""}`;
  const gpt = /^gpt-([\d.]+)-([a-z]+)$/.exec(id);
  return gpt ? `${cap(gpt[2]!)} ${gpt[1]}` : id;
}

const STATE: Record<string, [string, string]> = {
  ok: ["ok", "v poriadku"], limit: ["some", "na limite"], chyba: ["bad", "chyba"], expirovaný: ["bad", "treba prihlásiť"], vypnutý: ["", "vypnutý"],
};
const windowName = (s: number) => (s >= 86400 ? (s === 604800 ? "týždeň" : `${Math.round(s / 86400)} d`) : `${Math.round(s / 3600)} h`);

function renderProxy(ai: Ai) {
  const p = ai.proxy;
  const [dot, text] = !p ? ["", "stav nepoznám"] : p.reachable ? ["ok", "beží"] : ["bad", p.service ? `služba beží, ale ${p.problem || "neodpovedá"}` : "nebeží"];
  const accounts = (p?.accounts ?? []).map((a) => {
    const [cls, word] = STATE[a.state] ?? ["bad", a.state];
    const limits = a.limits.map((l) => `<div class="meter"><span class="k">${esc(windowName(l.window_s))}</span>${gauge(l.used, level(l.used))}<span class="v">${Math.round(l.used * 100)} %${l.resets_at ? `, obnoví sa ${stampOf(l.resets_at * 1000)}` : ""}</span></div>`).join("");
    const asked = a.requests ? `Za posledné 3 hodiny ${a.requests.toLocaleString("sk-SK")} požiadaviek, ${a.failed ? `${a.failed} zlyhalo` : "žiadna nezlyhala"}.` : "Za posledné 3 hodiny žiadna požiadavka.";
    return `<li><span class="dot ${cls}" aria-hidden="true"></span><div><span>${esc(a.provider)}, ${esc(a.account)}: <span class="${cls === "bad" ? "bad" : ""}">${esc(word)}</span></span><span class="sub">${esc(asked)}</span>${limits || `<span class="sub">Limit účtu proxy zatiaľ nepozná.</span>`}</div></li>`;
  }).join("");
  paint("proxy", `<ul class="accounts"><li><span class="dot ${dot}" aria-hidden="true"></span><div><span>CLIProxyAPI na asuse: ${esc(text)}</span>${p?.reachable && !accounts ? `<span class="sub">Nie je v nej prihlásený žiadny účet.</span>` : ""}</div></li>${accounts}</ul>`);
}

let span7 = true;
let tokens: Tokens | null = null;
let missing: string[] = [];
const fresh = (d: { fresh: number; output: number }) => d.fresh + d.output;

function shares(title: string, rows: Share[], name: (s: string) => string = (s) => s) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return `<div><h3>${title}</h3><ul>${rows.map(([n, t, s]) => `<li><span class="name">${esc(name(n))}</span><span>${big(t)}</span><span class="sub">${s === null ? "" : sessions(s)}</span>${gauge(t / max, "")}</li>`).join("")}</ul></div>`;
}

function renderTokens() {
  if (!tokens) return;
  const w = tokens.windows[span7 ? "7" : "30"];
  const days = tokens.days.slice(span7 ? -7 : -30);
  const max = Math.max(1, ...days.map(fresh));
  const named = (i: number) => span7 || (last - i) % 7 === 3; // once a week and off both edges, so a date never sticks out
  const last = days.length - 1;
  const bars = days.map((d, i) => `<div class="bar" data-i="${i}" title="${esc(`${dayName(d.day)}: ${big(fresh(d))}, ${sessions(d.sessions)}`)}"><i style="height:${Math.round((fresh(d) / max) * 1000) / 10}%"></i></div>`).join("");
  const names = days.map((d, i) => `<span>${named(i) ? esc(new Date(`${d.day}T12:00:00`).toLocaleDateString("sk-SK", span7 ? { weekday: "short" } : { day: "numeric", month: "numeric" })) : ""}</span>`).join("");
  const old = tokens.sources.filter((s) => !s.ok).map((s) => `${s.machine} naposledy ${stampOf(s.at)}`);
  const from = tokens.sources.map((s) => s.machine).sort();
  paint("tokens", `<p>${big(fresh(w))} nových tokenov, z toho ${big(w.output)} výstup, ${sessions(w.sessions)}.</p>
    <p class="hint">Nové sú vstup a výstup bez toho, čo sa opakovane číta z cache. Z cache sa prečítalo ďalších ${big(w.cached)}</p>
    <p class="readout" id="readout"></p>
    <div class="chart" role="img" aria-label="Nové tokeny po dňoch, najviac ${big(max)} za deň. Čísla sú v tabuľke nižšie."><div class="bars" style="--n:${days.length}">${bars}</div><div class="axis" style="--n:${days.length}">${names}</div></div>
    <div class="shares">${shares("Model", w.model, modelName)}${shares("Stroj", w.machine)}${shares("Projekt", w.project)}</div>
    <details class="rest"${$("#tokens details")?.hasAttribute("open") ? " open" : ""}><summary><h4>Po dňoch v tabuľke</h4></summary><table><tr><th>Deň</th><th>Nové</th><th>Výstup</th><th>Z cache</th><th>Relácie</th></tr>${[...days].reverse().map((d) => `<tr><td>${esc(dayName(d.day))}</td><td>${big(fresh(d))}</td><td>${big(d.output)}</td><td>${big(d.cached)}</td><td>${d.sessions}</td></tr>`).join("")}</table></details>
    <p class="hint">Ráta sa z relácií Claude Code a Codexu na strojoch ${esc(from.join(", "))}, aj mimo proxy.${missing.length ? ` Chýba ${esc(missing.join(", "))}, zberač ho ešte nezastihol.` : ""}${old.length ? ` Starší údaj: ${esc(old.join(", "))}.` : ""} OpenCode, Antigravity a claude.ai v tom nie sú. Relácia, ktorá išla cez viac dní, je v grafe v každom z nich.</p>`);
  readout(last);
}
function readout(i: number) {
  const d = tokens?.days.slice(span7 ? -7 : -30)[i];
  if (!d) return;
  $("#readout").textContent = `${dayName(d.day)}: ${big(fresh(d))} nových tokenov, ${sessions(d.sessions)}`;
  for (const b of document.querySelectorAll<HTMLElement>("#tokens .bar")) b.classList.toggle("on", b.dataset.i === String(i));
}
for (const type of ["pointerover", "click"]) $("#tokens").addEventListener(type, (e) => {
  const i = (e.target as Element).closest<HTMLElement>(".bar")?.dataset.i;
  if (i) readout(Number(i));
});
for (const b of document.querySelectorAll<HTMLElement>("[data-days]")) b.addEventListener("click", () => {
  span7 = b.dataset.days === "7";
  for (const x of document.querySelectorAll<HTMLElement>("[data-days]")) x.setAttribute("aria-pressed", String(x === b));
  renderTokens();
});

let aiTimer: ReturnType<typeof setTimeout> | undefined;
async function refreshAi() {
  clearTimeout(aiTimer);
  try {
    const ai = await getJson<Ai>("/stroje/ai");
    renderProxy(ai);
    tokens = ai.tokens;
    missing = ai.missing;
    if (tokens) renderTokens();
    else paint("tokens", `<p class="hint">Spotreba sa prvýkrát ráta, príde o pár minút.</p>`);
  } catch {
    if (!tokens) paint("proxy", `<p class="hint">Stav proxy sa nepodarilo načítať, skúšam znova.</p>`);
  }
  if (document.visibilityState === "visible") aiTimer = setTimeout(refreshAi, 60_000);
}

// ---- Parts: the address after # names a part, or a heading inside one (the links of what needs attention) ----

function part() {
  const id = decodeURIComponent(location.hash.slice(1)) || "prehlad";
  const target = document.getElementById(id);
  const tabs = [...document.querySelectorAll<HTMLElement>("[data-tab]")];
  const now = tabs.find((t) => t.dataset.tab === id) ?? target?.closest<HTMLElement>("[data-tab]") ?? tabs[0]!;
  for (const t of tabs) t.hidden = t !== now;
  for (const a of document.querySelectorAll<HTMLElement>("#tabs a")) {
    if (a.dataset.part === now.dataset.tab) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  if (target) target.scrollIntoView();
  else window.scrollTo(0, 0);
}
window.addEventListener("hashchange", part);
part();

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  refresh();
  refreshProcs();
  refreshAi();
});
refresh();
refreshProcs();
refreshAi();
