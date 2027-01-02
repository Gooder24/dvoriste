// What /stroje/zive (stroje.ts) and /stroje/disky (disky.ts) share: the machines' pixel icons, bars, sizes and dates in words.
export const $ = <T extends Element>(s: string) => document.querySelector<T>(s)!;
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

// 11×11 pixel glyphs, the same as in Prehľad dvora.
const ICONS: Record<string, string[]> = {
  x270: ["           ", " ######### ", " #.......# ", " #..#.#..# ", " #...#...# ", " #.......# ", " ######### ", "###########", "#.........#", "###########", "           "],
  asus: ["           ", " ######### ", " #...#...# ", " #..##...# ", " #.#####.# ", " #...##..# ", " ####x#### ", "###########", "#.........#", "###########", "           "],
  dell: ["           ", " ######### ", " #..###..# ", " #.#.#.#.# ", " #.#####.# ", " #..###..# ", " ######### ", "###########", "#.........#", "###########", "           "],
  e540: ["           ", " ######### ", " #.......# ", " #.#####.# ", " #.#...#.# ", " #.#####.# ", " ######### ", "###########", "#.........#", "###########", "           "],
  hp: ["           ", " ######### ", " #.......# ", " #.#...#.# ", " #.#####.# ", " #.#...#.# ", " ######### ", "###########", "#.........#", "###########", "           "],
  vps: ["           ", "           ", "    ###    ", "  ##...##  ", " #.......# ", "##.......##", "#.........#", "#.........#", " ######### ", "           ", "           "],
};

export function icon(id: string) {
  const g = ICONS[id] ?? [];
  let rects = "";
  g.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === "#" || ch === "x") rects += `<rect x="${x}" y="${y}" width="1" height="1"/>`; }));
  return `<svg class="pix" viewBox="0 0 11 11" aria-hidden="true">${rects}</svg>`;
}

// A bar; `peak` puts a mark where the highest value of the last 24 hours was.
export function gauge(frac: number | null, state: string, peak: number | null = null, title = "") {
  const w = (x: number) => Math.round(Math.min(Math.max(x, 0), 1) * 1000) / 10;
  return `<span class="gauge"${title ? ` title="${esc(title)}"` : ""}><span class="track"><span class="fill ${state}" style="width:${frac === null ? 0 : w(frac)}%"></span></span>${peak === null ? "" : `<i class="peak" style="left:${w(peak)}%"></i>`}</span>`;
}
export const size = (b: number) =>
  b >= 1e9 ? `${(b / 1e9).toLocaleString("sk-SK", { maximumFractionDigits: b < 1e10 ? 1 : 0 })} GB`
  : b >= 1e6 ? `${Math.round(b / 1e6)} MB`
  : b >= 1e3 ? `${Math.round(b / 1e3)} kB`
  : `${b} B`;
export const day = (s: number) => (s ? new Date(s * 1000).toLocaleDateString("sk-SK", { day: "numeric", month: "numeric", year: "numeric" }) : "–");
export const count = (n: number) => `${n.toLocaleString("sk-SK")} ${n === 1 ? "súbor" : n >= 2 && n <= 4 ? "súbory" : "súborov"}`;


export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  if (res.status === 401 || res.status === 403) { location.reload(); throw new Error("login"); }
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? String(res.status));
  return body;
}

// Ctrl+1 to 5 open the parts of the app in the order of the row, Ctrl+K the search over the files.
document.addEventListener("keydown", (e) => {
  if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
  const n = /^Digit([1-9])$/.exec(e.code);
  const to = e.code === "KeyK" ? document.querySelector<HTMLElement>('#tabs [data-part="disky"]:not([aria-current])')
    : n ? document.querySelectorAll<HTMLElement>("#tabs a")[Number(n[1]) - 1] : null;
  if (!to) return;
  e.preventDefault();
  to.click();
});
