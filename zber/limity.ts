#!/usr/bin/env node
// limity: how much AI coding plans of about $100 give for their price, as an RSS feed Karchi reads in Weft.
//
//   node zber/limity.ts      reads both sources, writes data/limity.json (history) and data/limity.xml
//
// Runs on hp once a day (limity.timer, README.md); src/server.ts serves the file as /static/limity.xml. The value
// against the price is ModelDial's estimate, the 5-hour limit and the coding score are BenchLM's. A new item appears
// only when a number or a rule changed. When a source cannot be read, the last item stays, and from the third day in a
// row one more item says that the overview is old.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const MODELDIAL = "https://modeldial.com/en/subscriptions";
const BENCHLM = "https://benchlm.ai/coding-plans";
const KEEP = 30;

/** `table`/`column`: where ModelDial has the plan. `bench`: BenchLM's row. `own`: the maker's own models; a score of
 *  somebody else's model on the plan is not shown. */
const PLANS = [
  { name: "Claude Max", table: "Claude", column: "Max", bench: "Claude Max|Anthropic|", own: /^Claude/ },
  { name: "Google Ultra 5×", table: "Google", column: "AI Ultra 5×", bench: "Google AI Ultra 5x|Google|", own: /^Gemini/ },
  { name: "ChatGPT Pro", table: "OpenAI", column: "Pro 100", bench: "ChatGPT Pro 100|OpenAI|", own: /^GPT/ },
  { name: "GLM Pro", table: "GLM", column: "Intl · Pro", bench: "GLM Coding Plan Pro|Z.ai|", own: /^GLM/ },
  { name: "MiniMax Build", table: "MiniMax", column: "Intl · Build", bench: "MiniMax M Plan Build|MiniMax|", own: /^MiniMax/ },
  { name: "Kimi Max", table: "Kimi", column: "Max", bench: "Kimi Max|Moonshot AI|", own: /^Kimi/ },
  { name: "Grok Plus", table: "Grok", column: "SuperGrok Plus · Legacy", bench: "Super|Anysphere|", own: /^Grok/ },
] as const;

export type Row = { name: string; price: number; times: number; model: string; five: boolean; score: { model: string; points: number } | null };
export type Item = { id: string; at: number; title: string; text: string };
export type State = { items: Item[]; failedSince: number | null };

/** HTML as its texts with "|" between them. */
export function texts(html: string) {
  const plain = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, "|")
    .replace(/&nbsp;|&#160;/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  return plain.replace(/\s+/g, " ").replace(/[| ]*\|[| ]*/g, "|").replace(/^\||\|$/g, "");
}

const dollars = (s: string | undefined) => (s === undefined ? NaN : Number(s.replaceAll(",", "")));

/** The price, the monthly API value and the model it is counted on, for one plan of ModelDial's page. */
export function value(page: string, table: string, column: string) {
  const start = page.indexOf(`aria-label="${table} allowances`);
  const html = start < 0 ? "" : page.slice(start, page.indexOf("</table>", start));
  const heads = [...html.matchAll(/<th scope="col"[^>]*>([\s\S]*?)<\/th>/g)].map((m) => texts(m[1]!));
  const n = heads.findIndex((h) => h.split("|")[0] === column);
  const body = html.slice(html.indexOf("<tbody"));
  const rows = [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => m[1]!);
  const row = rows.find((r) => r.includes("Chart default")) ?? rows[0] ?? "";
  const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => texts(m[1]!));
  const price = dollars(/\$([\d,.]+)/.exec(heads[n] ?? "")?.[1]);
  const worth = dollars(/API equiv\.[| ]*≈ ?\$([\d,.]+)/.exec(cells[n - 1] ?? "")?.[1]);
  // One cell for every plan, else a column has moved and the numbers would belong to another plan.
  if (n < 1 || cells.length !== heads.length - 1 || !(price > 0) || !(worth > 0)) throw new Error(`ModelDial: ${table} ${column} sa nedá prečítať`);
  return { price, worth, model: texts(row).split("|")[0]! };
}

/** The 5-hour limit and the strongest model's score of one plan in BenchLM's page (as texts). */
export function bench(page: string, row: string, own: RegExp): Pick<Row, "five" | "score"> {
  for (let i = page.indexOf(row); i >= 0; i = page.indexOf(row, i + 1)) {
    // "…|$99/mo|$79/mo yr|Kimi K3.1 Pro|74.4|#25|Also lists …|Kimi Code|5-hr, no weekly|": all of it before another price.
    const m = /^[^$]*\$[\d.,]+\/mo\|(?:\$[^|]*\|)?([^|$]+)\|(\d+(?:\.\d+)?)\|(?:· )?#\d+[^|$]*\|[^$]*?\|(No 5-hr|5-hr|Weekly|Monthly)[^|$]*\|/.exec(page.slice(i, i + 500));
    if (m) return { five: m[3] === "5-hr", score: own.test(m[1]!) ? { model: m[1]!, points: Number(m[2]) } : null };
  }
  throw new Error(`BenchLM: ${row} sa nedá prečítať`);
}

const sk = (n: number) => String(n).replace(".", ",");

export function overview(modeldial: string, benchlm: string): Row[] {
  const page = texts(benchlm);
  return PLANS.map((p) => {
    const { price, worth, model } = value(modeldial, p.table, p.column);
    const times = worth / price;
    return { name: p.name, price: Math.round(price), times: times < 10 ? Math.round(times * 10) / 10 : Math.round(times), model, ...bench(page, p.bench, p.own) };
  }).sort((a, b) => b.times - a.times);
}

/** ModelDial's own list of the latest changes, as it words them ("12/18 · OpenAI Calibrated −45%–47%"). */
export function changes(modeldial: string) {
  const list = /(?:^|\|)Recent updates\|(.*?)\|Details(?:\||$)/.exec(texts(modeldial))?.[1]?.split("|") ?? [];
  return list.flatMap((x) => {
    const m = /^(\d\d)\/(\d\d) · (.+)$/.exec(x);
    return m ? [`${Number(m[2])}. ${Number(m[1])}. ${m[3]}`] : [];
  }).slice(0, 5);
}

export function item(rows: Row[], changed: string[], now: number): Item {
  const lines = rows.map((r) => [
    `${r.name}, ${r.price} $: ${sk(r.times)}× (${r.model})`,
    r.five ? "má 5h limit" : "bez 5h limitu",
    r.score ? `skóre ${sk(r.score.points)} (${r.score.model})` : "vlastný model bez skóre",
  ].join("\n   "));
  const body = [
    ...lines,
    ...(changed.length ? [`Posledné zmeny podľa ModelDial:\n${changed.join("\n")}`] : []),
    "Číslo × hovorí, koľkokrát viac by to isté stálo cez API. Je to odhad. Skóre je za kódenie, najviac 100. Zdroj: ModelDial a BenchLM.",
  ].join("\n\n");
  return {
    id: createHash("sha256").update(body).digest("hex").slice(0, 24), at: now, text: body,
    title: `AI plány okolo 100 $: ${rows.slice(0, 3).map((r) => `${r.name} ${sk(r.times)}×`).join(", ")}`,
  };
}

/** The state after a day that read `fresh`, or null when a source failed. */
export function next(state: State, fresh: Item | null, now: number): State {
  if (fresh) return { failedSince: null, items: state.items[0]?.id === fresh.id ? state.items : [fresh, ...state.items].slice(0, KEEP) };
  const since = state.failedSince ?? now;
  const id = `stare-${since}`;
  if (now - since < 2 * 86_400_000 || state.items.some((i) => i.id === id)) return { ...state, failedSince: since };
  const old: Item = { id, at: now, title: "Prehľad AI plánov sa už tri dni nedá obnoviť", text: "Zdroj zmenil stránku alebo neodpovedá. Posledné čísla môžu byť staré." };
  return { failedSince: since, items: [old, ...state.items].slice(0, KEEP) };
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const rss = (items: Item[]) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Limity AI plánov</title><link>${MODELDIAL}</link><description>Koľko dajú AI plány za svoju cenu</description>
${items.map((i) => `<item><guid isPermaLink="false">${i.id}</guid><title>${xml(i.title)}</title><link>${MODELDIAL}</link><pubDate>${new Date(i.at).toUTCString()}</pubDate><description>${xml(i.text)}</description></item>`).join("\n")}
</channel></rss>
`;

async function page(url: string) {
  const r = await fetch(url, { headers: { "user-agent": "limits-feed/1.0" }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.text();
}

function save(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.tmp`, text);
  renameSync(`${path}.tmp`, path);
}

if (process.argv[1]?.endsWith("limity.ts")) {
  const data = process.env.LIMITY_DATA ?? "data";
  const file = join(data, "limity.json");
  const state: State = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as State) : { items: [], failedSince: null };
  const now = Date.now();
  let fresh: Item | null = null;
  try {
    const [modeldial, benchlm] = await Promise.all([page(MODELDIAL), page(BENCHLM)]);
    fresh = item(overview(modeldial, benchlm), changes(modeldial), now);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  }
  const after = next(state, fresh, now);
  save(file, JSON.stringify(after, null, 1));
  save(join(data, "limity.xml"), rss(after.items));
  console.log(after.items[0] ? `${after.items[0].title}\n\n${after.items[0].text}` : "nič");
}
