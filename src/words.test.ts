import assert from "node:assert/strict";
import { test } from "node:test";
import { english, schedule } from "./words.ts";

test("the collector's schedules come out in English, expressions stay", () => {
  const all: [string, string][] = [
    ["stále / podľa spúšťača", "always, or when triggered"],
    ["každých 5 min od konca behu, 2 min po štarte", "every 5 min after the last run ended, 2 min after the start"],
    ["každú hodinu od 08:00 do 22:00", "hourly from 08:00 to 22:00"],
    ["každú hodinu", "every hour"],
    ["po–pi 07:30", "Mon–Fri 07:30"],
    ["pondelok až piatok 07:30; sobota 09:00", "Monday to Friday 07:30; Saturday 09:00"],
    ["raz 14. 10. 2026 17:45", "once 14 Oct 2026 17:45"],
    ["*-*-* 09,12:20:00", "*-*-* 09,12:20:00"],
  ];
  for (const [sk, en] of all) assert.equal(schedule(sk), en);
});

test("known words are translated, a name Karchi gave stays", () => {
  assert.deepEqual(["Zálohy", "ostatné (31)", "bez projektu", "Učenie"].map(english), ["Backups", "others (31)", "no project", "Učenie"]);
});
