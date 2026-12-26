import { expect, test } from "bun:test";
import { bench, changes, item, next, rss, texts, value, type Row } from "./limity.ts";

const table = (cells: string) => `<div aria-label="Claude allowances, x"><table><thead><tr><th scope="col">Avg</th><th scope="col"><span>Pro</span><div>$20<small> / mo</small></div></th>
<th scope="col"><span>Max</span><div>$100<small> / mo</small></div></th></tr></thead><tbody><tr><th>Opus 9</th><td>x</td><td>y</td></tr><tr><th scope="row"><b>Opus 5.6</b><i>Chart default</i></th>${cells}</tr></tbody></table></div>`;
const cell = (n: string) => `<td>≈ <b>20</b><span>API equiv. ≈ <!-- -->$${n}</span></td>`;

test("value takes the plan's own column of the default model", () => {
  expect(value(table(cell("838.24") + cell("4,191.21")), "Claude", "Max")).toEqual({ price: 100, worth: 4191.21, model: "Opus 5.6" });
});
test("value refuses a moved column, a missing sample and a missing table", () => {
  expect(() => value(table(cell("838.24")), "Claude", "Max")).toThrow();
  expect(() => value(table(cell("838.24") + "<td>No sample</td>"), "Claude", "Max")).toThrow();
  expect(() => value("<p>", "Claude", "Max")).toThrow();
});
test("bench reads the 5-hour rule and only the maker's own score", () => {
  const p = "Claude Max|note|Claude Max|Anthropic|plans|$100/mo|Claude Opus 5.5|87.6|#6|Claude Code|5-hr + weekly|x|Pro 100|OpenAI|$100/mo|GPT-6.3 Astra|96.3|· #1 of 190|Codex|No 5-hr cap|x|M|Mini|$132/mo|$110/mo yr|DeepSeek V4.1|78.4|#18|Also lists M3|Own|5-hr + weekly|";
  expect(bench(p, "Claude Max|Anthropic|", /^Claude/)).toEqual({ five: true, score: { model: "Claude Opus 5.5", points: 87.6 } });
  expect(bench(p, "Pro 100|OpenAI|", /^GPT/).five).toBe(false);
  expect(bench(p, "M|Mini|", /^MiniMax/)).toEqual({ five: true, score: null });
  expect(() => bench(p, "Kimi", /^Kimi/)).toThrow();
});
test("changes are dated the Slovak way", () => {
  expect(changes("<a>Recent updates</a><b>12/08 · Pool −8.8%</b><b>Details</b>")).toEqual(["8. 12. Pool −8.8%"]);
});
const row: Row = { name: "Claude Max", price: 100, times: 8.7, model: "Opus", five: false, score: null };
test("a new item only when something changed, a warning once from the third day", () => {
  const day = 86_400_000;
  const a = item([row], [], 1);
  const s1 = next({ items: [], failedSince: null }, a, 1);
  expect(next(s1, item([row], [], day), day).items).toHaveLength(1);
  expect(next(s1, item([{ ...row, times: 9 }], [], day), day).items).toHaveLength(2);
  const f1 = next(s1, null, day);
  expect(f1.items).toHaveLength(1);
  const f3 = next(f1, null, 3 * day);
  expect(f3.items).toHaveLength(2);
  expect(next(f3, null, 4 * day).items).toHaveLength(2);
  expect(next(f3, a, 5 * day).failedSince).toBeNull();
});
test("rss escapes and texts unescape", () => {
  expect(rss([{ id: "a", at: 0, title: "A & <B>", text: "x" }])).toContain("A &amp; &lt;B&gt;");
  expect(texts("<p>A &amp; B</p><script>x</script>")).toBe("A & B");
});
