import assert from "node:assert/strict";
import { test } from "node:test";
import { volumes } from "./volumes.ts";

const GB = 1e9;
const scan = (machine: string, ...parts: [string, number, number][]) => ({ machine, parts: parts.map(([path, used, size]) => ({ path, used: used * GB, size: size * GB })) });

test("the live number replaces the scanned one, and what only the scan knows stays", () => {
  const live = { id: "e540", disk: [15 * GB, 22 * GB] as [number, number], disks: [{ name: "home", used: 21 * GB, size: 55 * GB }] };
  const got = volumes([live], [scan("e540", ["/", 14, 23], ["/boot", 1, 2], ["/home", 20, 55], ["Windows", 35, 38])]);
  assert.deepEqual(got.map((v) => [v.name, v.used / GB, v.size / GB, v.own]), [["systém", 15, 22, false], ["domov", 21, 55, false], ["Windows", 35, 38, false]]);
});

test("a machine without a scan, one that sleeps, and an external disk", () => {
  const got = volumes(
    [{ id: "vps", disk: [32 * GB, 80 * GB], disks: [] }, { id: "x270", disk: null, disks: [] }, { id: "asus", disk: [86 * GB, 99 * GB], disks: [{ name: "Hitachi", used: 1 * GB, size: 1000 * GB }] }],
    [scan("x270", ["/", 183, 254]), scan("asus", ["/", 86, 105])],
  );
  assert.deepEqual(got.map((v) => [v.machine, v.name, v.own]), [["vps", "systém", false], ["x270", "systém", false], ["asus", "systém", false], ["asus", "Hitachi", true]]);
});
