// /stroje: one tile per machine, refreshed every 5 s while the tab is visible, and below them every process of each
// machine (failures, what runs now with live CPU and RAM, what runs later, then the folded rest), refreshed every minute.
// Ctrl+F finds folded rows too.
import type { Machine, Usage } from "../machines.ts";
import type { Proc, Procs } from "../processes.ts";

const $ = <T extends Element>(s: string) => document.querySelector<T>(s)!;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

// 11×11 pixel glyphs, the same as in Prehľad dvora.
const ICONS: Record<string, string[]> = {
  x270: ["           ", " ######### ", " #.......# ", " #..#.#..# ", " #...#...# ", " #.......# ", " ######### ", "###########", "#.........#", "###########", "           "],
  asus: ["           ", " ######### ", " #...#...# ", " #..##...# ", " #.#####.# ", " #...##..# ", " ####x#### ", "###########", "#.........#", "###########", "           "],
  dell: ["           ", " ######### ", " #..###..# ", " #.#.#.#.# ", " #.#####.# ", " #..###..# ", " ######### ", "###########", "#.........#", "###########", "           "],
  e540: ["           ", " ######### ", " #.......# ", " #.#####.# ", " #.#...#.# ", " #.#####.# ", " ######### ", "###########", "#.........#", "###########", "           "],
  hp: ["           ", " ######### ", " #.......# ", " #.#...#.# ", " #.#####.# ", " #.#...#.# ", " ######### ", "###########", "#.........#", "###########", "           "],
  vps: ["           ", "           ", "    ###    ", "  ##...##  ", " #.......# ", "##.......##", "#.........#", "#.........#", " ######### ", "           ", "           "],
};

function icon(id: string) {
  const g = ICONS[id] ?? [];
  let rects = "";
  g.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === "#" || ch === "x") rects += `<rect x="${x}" y="${y}" width="1" height="1"/>`; }));
  return `<svg class="pix" viewBox="0 0 11 11" aria-hidden="true">${rects}</svg>`;
}

const ORDER_IDS = ["asus", "dell", "e540", "hp", "x270", "vps"];
const gb = (b: number) => (b / 1024 ** 3).toLocaleString("sk-SK", { maximumFractionDigits: b < 10 * 1024 ** 3 ? 1 : 0 });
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

function meter(label: string, frac: number | null, text: string) {
  const w = frac === null ? 0 : Math.round(Math.min(frac, 1) * 100);
  return `<div class="meter"><span class="k">${label}</span><span class="track"><span class="fill ${level(frac)}" style="width:${w}%"></span></span><span class="v">${text}</span></div>`;
}

function tile(m: Machine) {
  if (m.offline) {
    return `<article class="machine off">${head(m)}<p class="hint">Prehľad dvora ho teraz nedosiahne.</p></article>`;
  }
  const cpu = m.cpu === null ? null : m.cpu / 100;
  const mem = share(m.mem), disk = share(m.disk);
  const extra = [
    m.temp ? `${Math.round(m.temp)} °C` : null,
    m.load ? `záťaž ${m.load[0].toLocaleString("sk-SK")}${m.threads ? ` / ${m.threads}` : ""}` : null,
    `beží ${since(m.uptime)}`,
    m.battery ? `batéria ${m.battery.percent} %` : null,
  ].filter(Boolean).join(", ");
  return `<article class="machine">
  ${head(m)}
  <div class="cpu"><span class="big ${level(cpu)}">${m.cpu === null ? "–" : `${Math.round(m.cpu)} %`}</span><span class="k">procesor</span>${spark(m.history)}</div>
  ${meter("RAM", mem, m.mem ? `${gb(m.mem[0])} / ${gb(m.mem[1])} GB` : "–")}
  ${meter("disk", disk, m.disk ? `${gb(m.disk[0])} / ${gb(m.disk[1])} GB` : "–")}
  <p class="hint">${esc(extra)}</p>
</article>`;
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
    const data = (await res.json()) as { machines: Machine[]; usage: Usage; at: number };
    $("#machines").innerHTML = data.machines.map(tile).join("");
    usage = data.usage ?? {};
    paintUsage();
    $("#stamp").textContent = `Obnovené ${new Date(data.at).toLocaleTimeString("sk-SK")}, každých 5 s, kým je stránka otvorená.`;
  } catch {
    $("#stamp").textContent = "Zaťaženie sa nepodarilo načítať, skúšam znova.";
  }
  if (document.visibilityState === "visible") timer = setTimeout(refresh, 5_000);
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  refresh();
  refreshProcs();
});
refresh();
refreshProcs();
