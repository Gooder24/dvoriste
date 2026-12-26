import assert from "node:assert/strict";
import { test } from "node:test";
import { assertUniquePorts, foldersOf, parseUnit } from "./units.ts";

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
    ports: [8101],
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

test("a multi-site Partsheet unit shifts every port and copies every folder", () => {
  const unit = `[Service]
WorkingDirectory=%h/partsheet/apps/web
Environment=HOST=127.0.0.1
Environment=PARTSHEET_SITES=8090:%h/partsheet/apps/web/build/index.js:%h/partsheet/data/duchovne.sqlite,8095:%h/dvoriste-parodie/apps/web/build/index.js:%h/dvoriste-parodie/data/parodie.sqlite,8103:%h/general/apps/web/build/index.js:%h/general/data/general.sqlite
ExecStart=%h/.local/bin/node --max-semi-space-size=1 serve.js
MemoryMax=300M`;
  const web = parseUnit("partsheet-demo", unit, paths);
  assert.deepEqual(web?.ports, [8090, 8095, 8103]);
  assert.equal(
    web?.env.PARTSHEET_SITES,
    "18090:/srv/zastup/beh/home/partsheet/apps/web/build/index.js:/srv/zastup/beh/home/partsheet/data/duchovne.sqlite," +
      "18095:/srv/zastup/beh/home/dvoriste-parodie/apps/web/build/index.js:/srv/zastup/beh/home/dvoriste-parodie/data/parodie.sqlite," +
      "18103:/srv/zastup/beh/home/general/apps/web/build/index.js:/srv/zastup/beh/home/general/data/general.sqlite",
  );
  assert.deepEqual(foldersOf(unit), { home: ["partsheet", "dvoriste-parodie", "general"], srv: [] });
  assertUniquePorts([web!]);
  const dup = parseUnit("dvoriste-parodie", "Environment=PORT=8095\nExecStart=%h/.local/bin/node serve.js", paths)!;
  assert.throws(() => assertUniquePorts([web!, dup]), /duplicitný port 8095/);
});
