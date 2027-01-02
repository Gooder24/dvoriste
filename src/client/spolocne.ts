// What /stroje/zive (stroje.ts) and /stroje/disky (disky.ts) share: bars, sizes and dates in words, and the keys.
import { line, type Line } from "../ikony.ts";

export const $ = <T extends Element>(s: string) => document.querySelector<T>(s)!;
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

/** A bar; `frac` of it is filled. Its colour comes from `cls` (ok, some, bad) or from the machine around it. */
export const gauge = (frac: number | null, cls = "") =>
  `<span class="track"><i class="${cls}" style="width:${frac === null ? 0 : Math.round(Math.min(Math.max(frac, 0), 1) * 1000) / 10}%"></i></span>`;
/** How much of something is used, as a ring; `frac` 0 to 1. */
export const ring = (frac: number, cls = "") =>
  `<svg class="ring ${cls}" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.9"/><circle class="on" cx="18" cy="18" r="15.9" pathLength="100" stroke-dasharray="${Math.round(Math.min(Math.max(frac, 0), 1) * 100)} 100"/></svg>`;
export const stat = (o: { icon: Line; name: string; big: string; unit?: string; sub?: string; right?: string; bad?: boolean }) =>
  `<div class="stat"><h3>${line(o.icon)}${esc(o.name)}</h3><p class="big${o.bad ? " bad" : ""}">${esc(o.big)}${o.unit ? `<small>${esc(o.unit)}</small>` : ""}</p><p class="sub">${esc(o.sub ?? "")}</p>${o.right ?? ""}</div>`;
/** The state at the right of the title: green with the time of the data, red when they did not come. */
export function live(ok: boolean, text: string, at?: number) {
  const el = $<HTMLElement>("#live");
  el.className = ok ? "ok" : "bad";
  if (el.textContent !== text) el.textContent = text;
  if (at) $("#stamp").textContent = new Date(at).toLocaleTimeString("sk-SK");
}
export const percent = (x: number, digits = 0) => `${(x * 100).toLocaleString("sk-SK", { maximumFractionDigits: digits })}\u00a0%`;
export const size = (b: number) =>
  b >= 1e12 ? `${(b / 1e12).toLocaleString("sk-SK", { maximumFractionDigits: 2 })} TB`
  : b >= 1e9 ? `${(b / 1e9).toLocaleString("sk-SK", { maximumFractionDigits: b < 1e10 ? 1 : 0 })} GB`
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

// Ctrl+1 to 7 open the parts of the app in the order of the row, Ctrl+K the search over the files.
document.addEventListener("keydown", (e) => {
  if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
  const n = /^Digit([1-9])$/.exec(e.code);
  const to = e.code === "KeyK" ? document.querySelector<HTMLElement>('#tabs [data-part="disky"]:not([aria-current])')
    : n ? document.querySelectorAll<HTMLElement>("#tabs a")[Number(n[1]) - 1] : null;
  if (!to) return;
  e.preventDefault();
  to.click();
});
// The account menu closes on a click outside of it and on Esc.
const menu = $<HTMLDetailsElement>(".menu");
document.addEventListener("click", (e) => { if (!menu.contains(e.target as Node)) menu.open = false; });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") menu.open = false; });
// On a phone the row of parts is wider than the screen: the open one has to be in sight.
export function showPart() {
  const a = document.querySelector<HTMLElement>("#tabs [aria-current]");
  if (a) a.parentElement!.scrollLeft = a.offsetLeft - a.parentElement!.offsetLeft - 60;
}
showPart();
