// /stroje/disky: what fills the disks. Every machine on one bar and as a row of its own; the open one has its parts in
// plain words, its biggest files and its folders by size down to 1 MB, and a search goes over every machine. The address
// after # says which machine and folder is open (#e540:~/.cache), so Back works and a place can be linked.
// Keys: Ctrl+K search, arrows move over the machines and rows, Backspace one folder up, Esc closes the search.
import { diskLevel } from "../attention.ts";
import type { Cat, Folder, Hit, Node, Scan } from "../disks.ts";
import type { Entry, FileHit } from "../files.ts";
import { emblem, line, plate } from "../ikony.ts";
import type { Machine } from "../machines.ts";
import { volumes, type Volume } from "../volumes.ts";
import { english } from "../words.ts";
import { $, count, day, esc, gauge, getJson, live, percent, size } from "./spolocne.ts";

const ORDER = ["asus", "x270", "dell", "e540", "hp"];
let scans: Scan[] = [];
let disks: Row[] = [];
let at = { machine: "", path: "" };

const link = (m: string, p = "") => `#${m}${p ? `:${encodeURI(p).replaceAll("#", "%23")}` : ""}`;
function place() {
  const [, m = "", p = ""] = /^#([^:]*):?(.*)$/s.exec(location.hash) ?? [];
  let path = p;
  try { path = decodeURI(p).replaceAll("%23", "#"); } catch { /* a hand-written % */ }
  return { machine: scans.some((s) => s.machine === m) ? m : scans[0]!.machine, path };
}
const where = (p: string) => (p === "~" ? "home" : p === "/" ? "whole disk" : p);
const time = (t: number) => new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

// One line: a name, a bar against the biggest on the list, a size. A folder is a link, a file is not.
const row = (o: { href?: string; name: string; sub?: string; frac?: number; bytes: number; note?: string }) => {
  const body = `<span class="fname"><span title="${esc(o.name)}">${esc(o.name)}</span>${o.sub ? `<span class="sub" title="${esc(o.sub)}">${esc(o.sub)}</span>` : ""}</span>${o.frac === undefined ? "<span></span>" : gauge(o.frac)}<span class="v">${size(o.bytes)}</span><span class="d">${esc(o.note ?? "")}</span>`;
  return o.href ? `<li><a href="${esc(o.href)}">${body}</a></li>` : `<li><div>${body}</div></li>`;
};
const list = (rows: string[], kind = "") => `<ul class="sizes${kind}">${rows.join("")}</ul>`;
const fail = (e: unknown, text: string) => `<p class="hint">${esc(e instanceof Error && e.message !== "login" ? e.message : text)}</p>`;

// ---- Every machine: one bar of all the space, and a row for each ----

/** A machine with its built-in disks together, or an external disk. */
type Row = { id: string; machine: string; name: string; used: number; size: number; volumes: Volume[]; level: "bad" | "some" | "ok" };
function rowsOf(all: Volume[]): Row[] {
  const by = new Map<string, Volume[]>();
  for (const v of all) {
    const id = v.own ? `${v.machine}/${v.name}` : v.machine;
    by.set(id, [...(by.get(id) ?? []), v]);
  }
  return [...by].map(([id, vs]) => {
    const levels = vs.map((v) => diskLevel(v.machine, v.used, v.size));
    return {
      id, machine: vs[0]!.machine, name: vs[0]!.own ? vs[0]!.name : vs[0]!.machine, volumes: vs,
      used: vs.reduce((a, v) => a + v.used, 0), size: vs.reduce((a, v) => a + v.size, 0),
      level: levels.includes("bad") ? "bad" : levels.includes("some") ? "some" : "ok",
    };
  });
}

let low = false;
function overview() {
  const used = disks.reduce((a, d) => a + d.used, 0), all = disks.reduce((a, d) => a + d.size, 0);
  const full = [...disks].sort((a, b) => b.used / b.size - a.used / a.size);
  $("#total").innerHTML = `<p class="sum"><span><b>${size(used)}</b> used of ${size(all)}</span><span><b>${size(all - used)}</b> free</span></p>
    <div class="stack" aria-hidden="true">${full.map((d) => `<i class="m-${d.machine}" data-tip="${esc(d.id)}" style="flex-grow:${Math.round(d.used / 1e6)}"></i>`).join("")}<i class="free" style="flex-grow:${Math.round((all - used) / 1e6)}"></i></div>`;
  const warn = disks.filter((d) => d.level !== "ok").length;
  $("#filter").innerHTML = `<button type="button" aria-pressed="${!low}">All machines <span>${disks.length}</span></button><button type="button" data-low aria-pressed="${low}">${line("pozor")}Low space <span>${warn}</span></button>`;
  const by = $<HTMLSelectElement>("#sort").value;
  const rows = by === "meno" ? [...disks].sort((a, b) => a.name.localeCompare(b.name)) : by === "volne" ? [...disks].sort((a, b) => a.size - a.used - (b.size - b.used)) : full;
  $("#disks").innerHTML = `<div class="drow head"><span>Machine</span><span class="marks"><span>0</span><span>25</span><span>50</span><span>75</span><span>100%</span></span><span class="v">Used</span><span class="v">Free</span></div>${rows.filter((d) => !low || d.level !== "ok").map((d) => {
    const body = `<span class="who">${emblem(d.machine)}${esc(d.name)}${d.level === "ok" ? "" : `<span class="warn ${d.level}" title="Low space">${line("pozor")}</span>`}</span><span class="thick m-${d.machine}">${gauge(d.used / d.size)}</span><span class="v">${percent(d.used / d.size, 1)}</span><span class="v free">${size(d.size - d.used)}</span>`;
    const open = scans.some((s) => s.machine === d.id);
    return open ? `<a class="drow" href="${link(d.id)}" data-tip="${esc(d.id)}"${d.id === at.machine ? ` aria-current="true"` : ""}>${body}</a>` : `<div class="drow" data-tip="${esc(d.id)}">${body}</div>`;
  }).join("") || `<p class="hint">No disk is short of space.</p>`}`;
}
$("#filter").addEventListener("click", (e) => {
  const b = (e.target as Element).closest("button");
  if (!b) return;
  low = b.hasAttribute("data-low");
  overview();
  $<HTMLElement>(`#filter button[aria-pressed="true"]`).focus();
});
$("#sort").addEventListener("change", overview);

// The card with the disks of the machine under the pointer or the focus; the other machines fade on the bar above.
const tip = $<HTMLElement>("#tip");
function showTip(el: HTMLElement | null) {
  const d = el && disks.find((x) => x.id === el.dataset.tip);
  tip.hidden = !d;
  $(".stack")?.classList.toggle("dim", !!d);
  for (const i of document.querySelectorAll<HTMLElement>(".stack i")) i.classList.toggle("on", !!d && i.dataset.tip === d.id);
  if (!d || !el) return;
  tip.innerHTML = `<h3>${emblem(d.machine)}${esc(d.name)}<span>${size(d.size)} total</span></h3>${d.volumes.map((v) => {
    const level = diskLevel(v.machine, v.used, v.size);
    return `<div><p><span>${esc(v.name)}</span><span class="${level === "ok" ? "" : "low"}">${size(v.size - v.used)} free</span></p><span class="m-${v.machine}">${gauge(v.used / v.size)}</span><p class="sub"><span>${size(v.used)} of ${size(v.size)}</span><span>${percent(v.used / v.size, 1)}</span></p></div>`;
  }).join("")}`;
  const r = el.getBoundingClientRect(), box = tip.getBoundingClientRect();
  const row = el.classList.contains("drow");
  const left = Math.min(Math.max(8, row ? r.left + 190 : r.left), document.documentElement.clientWidth - box.width - 8);
  const over = r.top - box.height - 6;
  tip.style.left = `${left + window.scrollX}px`;
  tip.style.top = `${(over > 8 ? over : r.bottom + 6) + window.scrollY}px`;
}
for (const type of ["pointerover", "focusin"]) $("#view").addEventListener(type, (e) => {
  if (type === "pointerover" && (e as PointerEvent).pointerType === "touch") return;
  showTip((e.target as Element).closest<HTMLElement>("[data-tip]"));
});
$("#view").addEventListener("pointerleave", () => showTip(null));
$("#view").addEventListener("focusout", () => showTip(null));

// ---- The open machine ----

// The parts of one machine; one that is made of several folders folds them out.
function catRow(m: string, c: Cat, max: number) {
  const bar = (tag: string, attr: string) =>
    `<${tag}${attr}><span class="fname">${esc(english(c.name))}</span>${gauge(c.size / max)}<span class="v">${size(c.size)}</span></${tag}>`;
  if (c.paths.length === 1) return `<li>${bar("a", ` href="${esc(link(m, c.paths[0]!))}"`)}</li>`;
  return `<li><details data-paths="${esc(JSON.stringify(c.paths))}">${bar("summary", "")}<div></div></details></li>`;
}

function machine(s: Scan) {
  const d = disks.find((x) => x.id === s.machine)!;
  const max = Math.max(...s.cats.map((c) => c.size), s.hidden);
  $("#machine").innerHTML = `<h2>${plate(s.machine)}<span>${esc(s.machine)}<small>${size(d.used)} used of ${size(d.size)}${s.ok ? "" : `, files are from ${time(s.at)}, it did not answer the last scan`}</small></span></h2>
    <ul class="vols">${d.volumes.map((v) => `<li class="m-${s.machine}"><p><span>${esc(v.name)}</span><span class="${diskLevel(s.machine, v.used, v.size) === "ok" ? "" : "low"}">${size(v.size - v.used)} free</span></p>${gauge(v.used / v.size)}<p class="sub"><span>${size(v.used)} of ${size(v.size)}</span><span>${percent(v.used / v.size, 1)}</span></p></li>`).join("")}</ul>`;
  $("#parts").className = $("#biggest").className = $("#folder").className = `m-${s.machine}`;
  $("#parts").innerHTML = `${list([...s.cats.map((c) => catRow(s.machine, c, max)),
    ...(s.hidden > 5e8 ? [row({ name: "Not listed", sub: s.machine === "x270" ? "cannot be read without the password" : "overhead of the disk", frac: s.hidden / max, bytes: s.hidden })] : [])], " parts")}
    ${s.twice > 1e9 ? `<p class="hint">The parts add up to ${size(s.twice)} more than is really used: copies that share their space are counted more than once.</p>` : ""}`;
}

// The folders of a part are asked for when it is folded out.
$("#parts").addEventListener("toggle", async (e) => {
  const d = e.target as HTMLDetailsElement;
  const box = d.querySelector<HTMLElement>(":scope > div")!;
  if (!d.open || box.innerHTML) return;
  const m = at.machine;
  const paths = JSON.parse(d.dataset.paths ?? "[]") as string[];
  box.innerHTML = list(await Promise.all(paths.slice(0, 20).map(async (p) => {
    const f = await getJson<Folder>(`/stroje/disky/priecinok?m=${encodeURIComponent(m)}&p=${encodeURIComponent(p)}`).catch(() => null);
    return row({ href: link(m, p), name: where(p), bytes: f?.size ?? 0 });
  })));
}, true);

const nodeRow = (m: string, n: Node, max: number) =>
  row({ href: n.dir ? link(m, n.path) : undefined, name: n.name === "/" ? "Linux" : n.dir ? `${n.name}/` : n.name, frac: n.size / max, bytes: n.size, note: day(n.mtime) });

let folderSeq = 0;
async function folder(m: string, path: string) {
  const seq = ++folderSeq;
  const steps = path === "" ? [] : path === "/" ? ["/"] : path.split("/").map((_, i, all) => all.slice(0, i + 1).join("/") || "/");
  $("#crumbs").innerHTML = [`<a href="${link(m)}">${esc(m)}</a>`, ...steps.map((p) => `<a href="${esc(link(m, p))}">${esc(p === "/" ? "/" : p === "~" ? "~" : p.slice(p.lastIndexOf("/") + 1))}</a>`)].join(line("dalej"));
  const out = $<HTMLElement>("#folder");
  try {
    let f = await getJson<Folder>(`/stroje/disky/priecinok?m=${encodeURIComponent(m)}&p=${encodeURIComponent(path)}`);
    // Only e540 has more than one top (Windows); elsewhere start inside.
    if (!path && f.items.length === 1) f = await getJson<Folder>(`/stroje/disky/priecinok?m=${encodeURIComponent(m)}&p=${encodeURIComponent(f.items[0]!.path)}`);
    if (seq !== folderSeq) return;
    const max = Math.max(f.items[0]?.size ?? 0, f.small);
    const small = f.small > 1e4
      ? path.startsWith("~") ? `<li><details data-small="${esc(path)}"><summary><span class="fname">smaller than 1 MB</span>${gauge(f.small / max)}<span class="v">${size(f.small)}</span><span class="d"></span></summary><div></div></details></li>`
      : row({ name: path === "Windows" ? "compressed system and small files" : "smaller than 1 MB", frac: f.small / max, bytes: f.small }) : "";
    out.innerHTML = list([...f.items.map((n) => nodeRow(m, n, max)), small]) + (f.more ? `<p class="hint">The search finds ${f.more} more smaller items.</p>` : "");
  } catch (e) {
    if (seq === folderSeq) out.innerHTML = fail(e, "The folder could not be loaded.");
  }
}

// What is under 1 MB comes from the list of every file name (only the home, without caches and hidden folders).
$("#folder").addEventListener("toggle", async (e) => {
  const d = e.target as HTMLDetailsElement;
  const box = d.querySelector<HTMLElement>(":scope > div")!;
  if (!d.open || box.innerHTML) return;
  try {
    const f = await getJson<{ dirs: Entry[]; files: { name: string; size: number; mtime: number }[]; more: boolean }>(
      `/stroje/subory/priecinok?m=${encodeURIComponent(at.machine)}&p=${encodeURIComponent(d.dataset.small ?? "")}`);
    const rows = [...f.dirs.map((x) => ({ ...x, name: `${x.name}/`, sub: count(x.files) })), ...f.files.map((x) => ({ ...x, sub: "" }))].filter((x) => x.size < 1_048_576);
    box.innerHTML = rows.length ? list(rows.map((x) => row({ name: x.name, sub: x.sub, bytes: x.size, note: day(x.mtime) }))) : `<p class="hint">The names of such files are not collected here.</p>`;
  } catch {
    box.innerHTML = `<p class="hint">The names of small files in this folder are not collected.</p>`;
  }
}, true);

async function biggest(m: string) {
  const out = $<HTMLElement>("#biggest");
  try {
    const { files } = await getJson<{ files: Node[] }>(`/stroje/disky/najvacsie?m=${encodeURIComponent(m)}`);
    if (m !== at.machine) return;
    const rows = files.map((f) => row({ href: link(m, f.path.slice(0, f.path.lastIndexOf("/")) || "/"), name: f.name, sub: f.path.slice(0, f.path.lastIndexOf("/")) || "/", frac: f.size / files[0]!.size, bytes: f.size, note: day(f.mtime) }));
    out.innerHTML = list(rows.slice(0, 10)) + (rows.length > 10 ? `<details class="more"><summary>${line("dalej")}${rows.length - 10} more</summary>${list(rows.slice(10))}</details>` : "");
  } catch (e) {
    out.innerHTML = fail(e, "The files could not be loaded.");
  }
}

function show() {
  const next = place();
  const moved = next.machine !== at.machine;
  at = next;
  if (moved) {
    overview();
    machine(scans.find((s) => s.machine === at.machine)!);
    void biggest(at.machine);
  }
  close();
  void folder(at.machine, at.path).then(() => {
    if (at.path) $("#h-priecinky").scrollIntoView({ block: "start" });
  });
  if (moved && !at.path && location.hash) $("#machine").scrollIntoView({ block: "start" });
}

// ---- Search: what is over 1 MB comes at once, every other name after a pause in typing (a million names on hp's slow CPU). ----

const q = $<HTMLInputElement>("#q");
let timer: ReturnType<typeof setTimeout> | undefined;
let seq = 0;
function close() {
  q.value = "";
  clearTimeout(timer);
  seq++;
  $("#hits").innerHTML = "";
  $<HTMLElement>("#view").hidden = false;
}
const hitRow = (h: { machine: string; path: string; name: string; dir: boolean; size: number; mtime: number }) => {
  const up = h.path.slice(0, h.path.lastIndexOf("/")) || (h.path.startsWith("/") ? "/" : h.path);
  return row({ href: link(h.machine, h.dir ? h.path : up), name: h.dir ? `${h.name}/` : h.name, sub: `${h.machine} ${up}`, bytes: h.size, note: day(h.mtime) });
};
async function search(all = false) {
  const text = q.value.trim();
  if (text.length < 2) {
    if (!text) close();
    return;
  }
  const mine = ++seq;
  clearTimeout(timer);
  $<HTMLElement>("#view").hidden = true;
  const out = $<HTMLElement>("#hits");
  try {
    const big = await getJson<{ hits: Hit[]; more: boolean }>(`/stroje/disky/hladaj?q=${encodeURIComponent(text)}`);
    if (mine !== seq) return;
    const rows = big.hits.map((h) => hitRow({ ...h, dir: h.dir === 1 }));
    const first = rows.length ? `<h2>Found over 1 MB</h2>${big.more ? `<p class="hint">These are the first ${rows.length}, there are more. Add another word.</p>` : ""}${list(rows, " found")}` : "";
    out.innerHTML = `${first}<p class="hint">Searching the smaller ones too…</p>`;
    timer = setTimeout(async () => {
      try {
        const r = await getJson<{ dirs: (Entry & { machine: string })[]; files: FileHit[]; more: boolean }>(`/stroje/subory/hladaj?q=${encodeURIComponent(text)}`);
        if (mine !== seq) return;
        const seen = new Set(big.hits.map((h) => `${h.machine} ${h.path}`));
        const rest = [
          ...r.dirs.map((d) => ({ ...d, dir: true })),
          ...r.files.map((f) => ({ ...f, path: `${f.dir}/${f.name}`, dir: false })),
        ].filter((h) => !seen.has(`${h.machine} ${h.path}`));
        out.innerHTML = first + (rest.length ? `<h2>${first ? "More, newest first" : "Newest first"}</h2>${r.more ? `<p class="hint">There are more, add another word.</p>` : ""}${list(rest.map(hitRow), " found")}`
          : first ? "" : `<p class="hint">Nothing like that is on the machines.</p>`);
      } catch (e) {
        if (mine === seq) out.innerHTML = first + fail(e, "The search of the smaller files failed.");
      }
    }, all ? 0 : 600);
  } catch (e) {
    if (mine === seq) out.innerHTML = fail(e, "The search failed.");
  }
}
let typing: ReturnType<typeof setTimeout> | undefined;
q.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(search, 150); });
$("#search").addEventListener("submit", (e) => { e.preventDefault(); clearTimeout(typing); void search(true); });
// A hit in the folder that is already open changes no address.
$("#hits").addEventListener("click", (e) => { if ((e.target as Element).closest("a")?.getAttribute("href") === location.hash) show(); });

// ---- Keys ----

document.addEventListener("keydown", (e) => {
  if (e.ctrlKey && !e.altKey && !e.shiftKey && e.code === "KeyK") { e.preventDefault(); q.focus(); q.select(); return; }
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key === "Escape" && q.value) { close(); q.focus(); }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    const rows = [...document.querySelectorAll<HTMLElement>(".fsearch input, a.drow, .sizes a, .sizes summary")].filter((x) => x.checkVisibility());
    const i = rows.indexOf(document.activeElement as HTMLElement);
    const next = rows[Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1))];
    if (next) { e.preventDefault(); next.focus(); }
  }
  if (e.key === "Backspace" && document.activeElement !== q && at.path) {
    const i = at.path.lastIndexOf("/");
    location.hash = link(at.machine, i > 0 ? at.path.slice(0, i) : i === 0 && at.path !== "/" ? "/" : "");
  }
});

async function load() {
  live(true, "Loading");
  try {
    // The live numbers may be missing (the collector on asus is off), the scan alone is enough for the page.
    const [{ machines }, now] = await Promise.all([
      getJson<{ machines: Scan[] }>("/stroje/disky/stroje"),
      getJson<{ machines: Machine[] }>("/stroje/api").catch(() => null),
    ]);
    scans = ORDER.flatMap((id) => machines.filter((s) => s.machine === id));
    if (!scans.length) throw new Error("The list of disks is empty.");
    disks = rowsOf(volumes(now?.machines ?? [], scans));
    live(true, now ? "Live" : "Last scan");
    const scanned = Math.max(...scans.map((s) => s.at));
    $("#stamp").textContent = `files ${time(scanned)}`;
    $<HTMLElement>("#stamp").title = "Files and folders are scanned five times a day, the used space is from this moment.";
    at = { machine: "", path: "" };
    show();
  } catch (e) {
    live(false, e instanceof Error && e.message !== "login" ? e.message : "Could not be loaded");
  }
}
window.addEventListener("hashchange", show);
$("#reload").addEventListener("click", load);
void load();
