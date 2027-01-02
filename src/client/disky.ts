// /stroje/disky: what fills the disks. A machine, its parts by size in plain words, its folders by size down to 1 MB,
// its biggest files, and a search over every machine. The address after # says which machine and folder is open
// (#e540:~/.cache), so Back works and a place can be linked. Keys: Ctrl+K search, Ctrl+1 to 5 machines, arrows move
// over the rows, Backspace one folder up, Esc closes the search.
import { diskLevel } from "../attention.ts";
import type { Cat, Folder, Hit, Node, Scan } from "../disks.ts";
import type { Entry, FileHit } from "../files.ts";
import { $, count, day, esc, gauge, getJson, icon, size } from "./spolocne.ts";

const ORDER = ["asus", "x270", "dell", "e540", "hp"];
let scans: Scan[] = [];
let at = { machine: "", path: "" };

const link = (m: string, p = "") => `#${m}${p ? `:${encodeURI(p).replaceAll("#", "%23")}` : ""}`;
function place() {
  const [, m = "", p = ""] = /^#([^:]*):?(.*)$/s.exec(location.hash) ?? [];
  let path = p;
  try { path = decodeURI(p).replaceAll("%23", "#"); } catch { /* a hand-written % */ }
  return { machine: scans.some((s) => s.machine === m) ? m : scans[0]!.machine, path };
}
const sum = (s: Scan, k: "size" | "used") => s.parts.reduce((a, p) => a + p[k], 0);
const where = (p: string) => (p === "~" ? "domov" : p === "/" ? "celý disk" : p);
const time = (t: number) => new Date(t).toLocaleString("sk-SK", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });

// One line: a name, a bar against the biggest on the list, a size. A folder is a link, a file is not.
const row = (o: { href?: string; name: string; sub?: string; frac?: number; bytes: number; note?: string }) => {
  const body = `<span class="fname">${esc(o.name)}${o.sub ? `<span class="sub" title="${esc(o.sub)}">${esc(o.sub)}</span>` : ""}</span>${o.frac === undefined ? "<span></span>" : gauge(o.frac, "")}<span class="v">${size(o.bytes)}</span><span class="d">${esc(o.note ?? "")}</span>`;
  return o.href ? `<li><a href="${esc(o.href)}">${body}</a></li>` : `<li><div>${body}</div></li>`;
};
const list = (rows: string[], kind = "") => `<ul class="sizes${kind}">${rows.join("")}</ul>`;
const fail = (e: unknown, text: string) => `<p class="hint">${esc(e instanceof Error && e.message !== "login" ? e.message : text)}</p>`;

function picks() {
  $("#picks").innerHTML = scans.map((s, i) => {
    const used = sum(s, "used"), all = sum(s, "size");
    return `<a href="${link(s.machine)}"${s.machine === at.machine ? ` aria-current="true"` : ""} title="Ctrl+${i + 1}">${icon(s.machine)}<span class="who">${esc(s.machine)}</span><span class="v">${Math.round((used / all) * 100)} %</span>${gauge(used / all, diskLevel(s.machine, used, all))}<span class="sub">voľných ${size(all - used)}</span></a>`;
  }).join("");
}

// The parts of one machine; one that is made of several folders folds them out.
function catRow(m: string, c: Cat, max: number) {
  const bar = (tag: string, attr: string, mark: string) =>
    `<${tag}${attr}><span class="fname">${esc(c.name)}${mark}</span>${gauge(c.size / max, "")}<span class="v">${size(c.size)}</span><span class="d"></span></${tag}>`;
  if (c.paths.length === 1) return `<li>${bar("a", ` href="${esc(link(m, c.paths[0]!))}"`, "")}</li>`;
  return `<li><details data-paths="${esc(JSON.stringify(c.paths))}">${bar("summary", "", "")}<div></div></details></li>`;
}

function machine(s: Scan) {
  const used = sum(s, "used"), all = sum(s, "size");
  const max = Math.max(...s.cats.map((c) => c.size), s.hidden);
  const parts = s.parts.filter((p) => p.size > 5e9);
  const notes = [
    s.ok ? "" : `Teraz neodpovedal, toto je stav z ${time(s.at)}.`,
    s.twice > 1e9 ? `Časti majú spolu o ${size(s.twice)} viac, než je naozaj obsadené: kópie, ktoré zdieľajú miesto, sú v nich viackrát.` : "",
  ].filter(Boolean);
  $("#machine").innerHTML = `<h2>${esc(s.machine)}: obsadených ${size(used)} z ${size(all)}</h2>
  ${parts.length > 1 ? `<ul class="parts">${parts.map((p) => `<li><span class="fname">${esc(p.path === "/" ? "systém (/)" : p.path)}</span>${gauge(p.used / p.size, diskLevel(s.machine, p.used, p.size))}<span class="v">voľných ${size(p.size - p.used)} z ${size(p.size)}</span></li>`).join("")}</ul>` : ""}
  ${notes.map((n) => `<p class="hint">${esc(n)}</p>`).join("")}
  ${list([...s.cats.map((c) => catRow(s.machine, c, max)),
    ...(s.hidden > 5e8 ? [row({ name: "Nerozpísané", sub: s.machine === "x270" ? "bez hesla sa to nedá čítať" : "réžia disku", frac: s.hidden / max, bytes: s.hidden })] : [])])}`;
}

// The folders of a part are asked for when it is folded out.
$("#machine").addEventListener("toggle", async (e) => {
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
  $("#crumbs").innerHTML = [`<a href="${link(m)}">${esc(m)}</a>`, ...steps.map((p) => `<a href="${esc(link(m, p))}">${esc(p === "/" ? "/" : p === "~" ? "~" : p.slice(p.lastIndexOf("/") + 1))}</a>`)].join("<span>›</span>");
  const out = $<HTMLElement>("#folder");
  try {
    let f = await getJson<Folder>(`/stroje/disky/priecinok?m=${encodeURIComponent(m)}&p=${encodeURIComponent(path)}`);
    // Only e540 has more than one top (Windows); elsewhere start inside.
    if (!path && f.items.length === 1) f = await getJson<Folder>(`/stroje/disky/priecinok?m=${encodeURIComponent(m)}&p=${encodeURIComponent(f.items[0]!.path)}`);
    if (seq !== folderSeq) return;
    const max = Math.max(f.items[0]?.size ?? 0, f.small);
    const small = f.small > 1e4
      ? path.startsWith("~") ? `<li><details data-small="${esc(path)}"><summary><span class="fname">menšie než 1 MB</span>${gauge(f.small / max, "")}<span class="v">${size(f.small)}</span><span class="d"></span></summary><div></div></details></li>`
      : row({ name: path === "Windows" ? "skomprimovaný systém a drobné súbory" : "menšie než 1 MB", frac: f.small / max, bytes: f.small }) : "";
    out.innerHTML = list([...f.items.map((n) => nodeRow(m, n, max)), small]) + (f.more ? `<p class="hint">Ďalších ${f.more} menších položiek nájde hľadanie.</p>` : "");
  } catch (e) {
    if (seq === folderSeq) out.innerHTML = fail(e, "Priečinok sa nepodarilo načítať.");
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
    box.innerHTML = rows.length ? list(rows.map((x) => row({ name: x.name, sub: x.sub, bytes: x.size, note: day(x.mtime) }))) : `<p class="hint">Mená takýchto súborov tu nezbieram.</p>`;
  } catch {
    box.innerHTML = `<p class="hint">Mená malých súborov z tohto priečinka nezbieram.</p>`;
  }
}, true);

async function biggest(m: string) {
  const out = $<HTMLElement>("#biggest");
  try {
    const { files } = await getJson<{ files: Node[] }>(`/stroje/disky/najvacsie?m=${encodeURIComponent(m)}`);
    if (m !== at.machine) return;
    out.innerHTML = list(files.map((f) => row({ href: link(m, f.path.slice(0, f.path.lastIndexOf("/")) || "/"), name: f.name, sub: f.path.slice(0, f.path.lastIndexOf("/")) || "/", frac: f.size / files[0]!.size, bytes: f.size, note: day(f.mtime) })));
  } catch (e) {
    out.innerHTML = fail(e, "Súbory sa nepodarilo načítať.");
  }
}

function show() {
  const next = place();
  const moved = next.machine !== at.machine;
  at = next;
  if (moved) {
    picks();
    machine(scans.find((s) => s.machine === at.machine)!);
    void biggest(at.machine);
  }
  close();
  void folder(at.machine, at.path).then(() => {
    if (at.path) $("#h-priecinky").scrollIntoView({ block: "start" });
  });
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
    const first = rows.length ? `<h2>Nájdené nad 1 MB</h2>${big.more ? `<p class="hint">Ukazujem prvých ${rows.length}, nájdených je viac. Pridaj ďalšie slovo.</p>` : ""}${list(rows, " found")}` : "";
    out.innerHTML = `${first}<p class="hint">Hľadám aj medzi menšími…</p>`;
    timer = setTimeout(async () => {
      try {
        const r = await getJson<{ dirs: (Entry & { machine: string })[]; files: FileHit[]; more: boolean }>(`/stroje/subory/hladaj?q=${encodeURIComponent(text)}`);
        if (mine !== seq) return;
        const seen = new Set(big.hits.map((h) => `${h.machine} ${h.path}`));
        const rest = [
          ...r.dirs.map((d) => ({ ...d, dir: true })),
          ...r.files.map((f) => ({ ...f, path: `${f.dir}/${f.name}`, dir: false })),
        ].filter((h) => !seen.has(`${h.machine} ${h.path}`));
        out.innerHTML = first + (rest.length ? `<h2>${first ? "Ďalšie, od najnovších" : "Od najnovších"}</h2>${r.more ? `<p class="hint">Nájdených je viac, pridaj ďalšie slovo.</p>` : ""}${list(rest.map(hitRow), " found")}`
          : first ? "" : `<p class="hint">Nič také na strojoch nie je.</p>`);
      } catch (e) {
        if (mine === seq) out.innerHTML = first + fail(e, "Hľadanie medzi menšími súbormi zlyhalo.");
      }
    }, all ? 0 : 600);
  } catch (e) {
    if (mine === seq) out.innerHTML = fail(e, "Hľadanie zlyhalo.");
  }
}
let typing: ReturnType<typeof setTimeout> | undefined;
q.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(search, 150); });
$("#search").addEventListener("submit", (e) => { e.preventDefault(); clearTimeout(typing); void search(true); });
// A hit in the folder that is already open changes no address.
$("#hits").addEventListener("click", (e) => { if ((e.target as Element).closest("a")?.getAttribute("href") === location.hash) show(); });

// ---- Keys ----

document.addEventListener("keydown", (e) => {
  if (e.ctrlKey && !e.altKey && !e.shiftKey) {
    const m = /^Digit([1-9])$/.exec(e.code);
    if (e.code === "KeyK") { q.focus(); q.select(); }
    else if (m && scans[Number(m[1]) - 1]) location.hash = link(scans[Number(m[1]) - 1]!.machine);
    else return;
    e.preventDefault();
    return;
  }
  if (e.altKey || e.metaKey) return;
  if (e.key === "Escape" && q.value) { close(); q.focus(); }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    const rows = [...document.querySelectorAll<HTMLElement>("main input, .picks a, .sizes a, .sizes summary")].filter((x) => x.checkVisibility());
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
  try {
    const { machines } = await getJson<{ machines: Scan[] }>("/stroje/disky/stroje");
    scans = ORDER.flatMap((id) => machines.filter((s) => s.machine === id));
    if (!scans.length) throw new Error("Zoznam diskov je prázdny.");
    $("#stamp").textContent = `Zmerané ${time(Math.max(...scans.map((s) => s.at)))}, meria sa päťkrát denne.`;
    at = { machine: "", path: "" };
    show();
  } catch (e) {
    $("#stamp").textContent = e instanceof Error && e.message !== "login" ? e.message : "Disky sa nepodarilo načítať.";
  }
}
window.addEventListener("hashchange", show);
void load();
