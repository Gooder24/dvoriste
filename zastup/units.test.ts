import assert from "node:assert/strict";
import { test } from "node:test";
import { foldersOf, parseUnit } from "./units.ts";

const paths = { home: "/srv/zastup/beh/home", srv: "/srv/zastup/beh/srv", node: "/usr/local/node" };
const streak = `[Unit]
Description=Streak (zdroj %h/ine)
[Service]
WorkingDirectory=%h/streak
Environment=PORT=8101
Environment=HOST=127.0.0.1
Environment=DB=%h/streak/data/streak.sqlite
Environment=ADMIN=100.64.0.1:8102
EnvironmentFile=%h/.config/streak.env
ExecStart=%h/.local/bin/node src/server.ts
MemoryMax=150M`;

test("a node website moves to the copied folder and the shifted port", () => {
  assert.deepEqual(parseUnit("streak", streak, paths), {
    name: "streak",
    port: 8101,
    cwd: "/srv/zastup/beh/home/streak",
    env: { PORT: "18101", HOST: "127.0.0.1", DB: "/srv/zastup/beh/home/streak/data/streak.sqlite" },
    envFiles: ["/srv/zastup/beh/home/.config/streak.env"],
    cmd: ["/usr/local/node", "src/server.ts"],
    memory: "150M",
  });
  assert.deepEqual(foldersOf(streak), { home: ["streak"], srv: [] });
});

test("a static website of python's http.server", () => {
  const unit = "ExecStart=/usr/bin/python3 -I -m http.server 3490 --bind 127.0.0.1 --directory /srv/spotrex-demo";
  const web = parseUnit("spotrex-demo", unit, paths);
  assert.equal(web?.port, 3490);
  assert.equal(web?.cmd.join(" "), "/usr/bin/python3 -I -m http.server 13490 --bind 127.0.0.1 --directory /srv/zastup/beh/srv/spotrex-demo");
  assert.deepEqual(foldersOf(unit), { home: [], srv: ["spotrex-demo"] });
});

test("a unit without a port is not a website", () => {
  assert.equal(parseUnit("zaloha-weby", "ExecStart=%h/.local/bin/zaloha-weby", paths), null);
});
