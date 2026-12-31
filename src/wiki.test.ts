// The public articles: they render, link only to pages that exist, and hold nothing private.
import assert from "node:assert/strict";
import { test } from "node:test";
import { IDS, wiki } from "./wiki.ts";

// Without the search script, whose strings are not links.
const pages = [...wiki].map(([path, body]) => [path, body.toString().replace(/<script>[\s\S]*<\/script>/, "")] as const);

test("one page per machine and the main page", () => assert.deepEqual([...wiki.keys()], ["/stroje", ...IDS.map((id) => `/stroje/${id}`)]));

test("every link and citation leads somewhere, and no markup is left over", () => {
  for (const [path, html] of pages) {
    for (const [, to = ""] of html.matchAll(/href="(\/stroje[^"]*)"/g)) assert.ok(wiki.has(to) || to === "/stroje/zive", `${path} → ${to}`);
    for (const [, id = ""] of html.matchAll(/href="#([^"]*)"/g)) assert.ok(html.includes(`id="${id}"`), `${path} → #${id}`);
    assert.doesNotMatch(html, /\[\[|\]\]|\*\*|\{\w+\}|undefined/, path);
  }
});

test("no prices, MAC or IP addresses, phone numbers or e-mails on a public page", () => {
  for (const [path, html] of pages) {
    assert.doesNotMatch(html, /€|\bEUR\b|(?:[0-9a-f]{2}:){5}[0-9a-f]{2}|\b\d{1,3}(?:\.\d{1,3}){3}\b|\+421|IMEI|[\w.]+@[\w-]+\.\w+/i, path);
  }
});
