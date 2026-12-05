// /stroje: one tile per machine, refreshed every 5 s while the tab is visible.
import type { Machine } from "../machines.ts";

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

let timer: ReturnType<typeof setTimeout> | undefined;

async function refresh() {
  clearTimeout(timer);
  try {
    const res = await fetch("/stroje/api", { cache: "no-store" });
    if (res.status === 401 || res.status === 403) { location.reload(); return; }
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as { machines: Machine[]; at: number };
    $("#machines").innerHTML = data.machines.map(tile).join("");
    $("#stamp").textContent = `Obnovené ${new Date(data.at).toLocaleTimeString("sk-SK")}, každých 5 s, kým je stránka otvorená.`;
  } catch {
    $("#stamp").textContent = "Zaťaženie sa nepodarilo načítať, skúšam znova.";
  }
  if (document.visibilityState === "visible") timer = setTimeout(refresh, 5_000);
}

document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refresh(); });
refresh();
