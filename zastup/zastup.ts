// Stand-in for hp on e540 (README.md). Runs as root through /usr/local/sbin/zastup, which holds a lock:
//   kopia    copy the websites and their data from hp (timer, every 30 min)
//   skuska   start the copy without the tunnel, ask every website, stop (timer, every night)
//   prevezmi start the copy and connect it to the Cloudflare tunnel
//   vrat     disconnect and stop
//   straz    (no lock) watch: prevezmi when Cloudflare has no connection to hp, vrat when hp is back
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { assertUniquePorts, foldersOf, parseUnit, SHIFT, type Web } from "./units.ts";

const HP = "hp-620@hp-620"; // Tailscale name, so no address is written in this public repo
const LIB = "/usr/local/lib/zastup";
const NODE = `${LIB}/node`;
const ROOT = "/srv/zastup";
const COPY = `${ROOT}/kopia`; // what came from hp, never run from
const RUN = `${ROOT}/beh`; // thrown away after each run
const ACTIVE = "/run/zastup.aktivny";
const SONGBOOK = 8088; // Apache with PHP and MariaDB; every other website is a user unit on hp
const START: Record<number, string> = { [SONGBOOK]: "/index.php", 8090: "/chords", 8095: "/lyrics", 8103: "/chords" }; // where a website serves 200 directly
const EXPECT: Record<number, RegExp> = { 8090: /<title>[^<]*Partsheet/, 8095: /<title>[^<]*Dvorište/, 8103: /<title>[^<]*General/ };
const REQUIRED_PORTS = [8090, 8095, 8103, 8096, 8099, 8100, 8101];
const PROBES = ["https://partsheet.dvoriste.xyz/", "https://parodie.dvoriste.xyz/"];
const SSH = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=8", "-o", "StrictHostKeyChecking=accept-new",
  "-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=3"]; // a copy must not hang, and hold the lock, when hp disappears;

const sh = (cmd: string, args: string[], input?: string) =>
  execFileSync(cmd, args, { input, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["pipe", "pipe", "inherit"] });
const hp = (script: string) => sh("ssh", [...SSH, HP, "bash -s"], `set -euo pipefail\n${script}`);
const pull = (from: string, to: string, ...options: string[]) =>
  sh("rsync", ["-a", "--delete", "-e", `ssh ${SSH.join(" ")}`, ...options, `${HP}:${from}`, to]);

function webs(): Web[] {
  const paths = { home: `${RUN}/home`, srv: `${RUN}/srv`, node: NODE };
  const list = readdirSync(`${COPY}/units`)
    .filter((f) => f.endsWith(".service"))
    .map((f) => parseUnit(f.slice(0, -8), readFileSync(`${COPY}/units/${f}`, "utf8"), paths))
    .filter((w) => w !== null);
  assertUniquePorts(list);
  return list;
}

function copy() {
  if (existsSync(ACTIVE)) return console.log("e540 práve zastupuje hp, kópia sa nemení");
  for (const d of ["units", "home/.config", "srv", "etc"]) mkdirSync(`${COPY}/${d}`, { recursive: true, mode: 0o700 });
  pull(".config/systemd/user/", `${COPY}/units/`, "--include=*.service", "--exclude=*");

  const texts = readdirSync(`${COPY}/units`).map((f) => readFileSync(`${COPY}/units/${f}`, "utf8"));
  const sites = texts.filter((t) => parseUnit("", t, { home: "", srv: "", node: "" }));
  const home = [...new Set(sites.flatMap((t) => foldersOf(t).home))];
  const srv = [...new Set(["spevnik", ...sites.flatMap((t) => foldersOf(t).srv)])];
  const envs = [...new Set(sites.flatMap((t) => [...t.matchAll(/^EnvironmentFile=%h\/\.config\/([\w.-]+)$/gm)].map((m) => m[1]!)))];

  // A live SQLite file must not be copied while somebody writes to it, so hp first makes a snapshot of each one
  // that changed. subory.sqlite is a big list only /stroje uses.
  hp(`cd ~; for d in ${home.join(" ")}; do
    [ -d "$d/data" ] || continue
    find "$d/data" -name '*.sqlite' ! -name '*.pred-*' ! -name '*.po-*' ! -name subory.sqlite ! -path '*stare*' | while read -r f; do
      s=.cache/zastup/$f
      if [ ! -e "$s" ] || [ "$f" -nt "$s" ] || [ "$f-wal" -nt "$s" ]; then
        mkdir -p "$(dirname "$s")"; sqlite3 "$f" ".timeout 10000" ".backup '$s.nova'" </dev/null; mv "$s.nova" "$s"
      fi
    done
  done`);
  const skip = ["*.sqlite", "*.sqlite-*", "*.sqlite.bak*", "*.bak-*", "build-prev-*", "spevniky-stare-*", ".git"].map((p) => `--exclude=${p}`);
  for (const d of home) pull(`${d}/`, `${COPY}/home/${d}/`, "--chown=weby:weby", ...skip);
  pull(".cache/zastup/", `${COPY}/snimky/`, "--chown=weby:weby");
  for (const e of envs) pull(`.config/${e}`, `${COPY}/home/.config/${e}`, "--chown=root:root");
  for (const d of srv) pull(`/srv/${d}/`, `${COPY}/srv/${d}/`, d === "spevnik" ? "--chown=www-data:www-data" : "--chown=weby:weby", "--exclude=.git");
  pull("/etc/apache2/sites-available/spevnik.conf", `${COPY}/etc/spevnik.conf`);

  const save = (file: string, text: string) => {
    writeFileSync(`${file}.nova`, text, { mode: 0o600 });
    renameSync(`${file}.nova`, file);
  };
  save(
    `${COPY}/etc/spevnik.sql`,
    hp(`u="'spevnik'@'localhost'"
      echo "DROP USER IF EXISTS $u;"
      { sudo -n mariadb -N -e "SHOW CREATE USER $u"; sudo -n mariadb -N -e "SHOW GRANTS FOR $u"; } | sed 's/$/;/'
      sudo -n mariadb-dump --single-transaction --routines --triggers --databases songbook`),
  );
  save(`${COPY}/etc/tunnel-token`, hp("sudo -n cat /etc/cloudflared/tunnel-token"));
  writeFileSync(`${COPY}/hotova`, "");
  console.log(`skopírované: ${webs().map((w) => w.name).join(", ")}, spevnik`);
}

function stop() {
  sh("systemctl", ["stop", "zastup-tunel.service", "zastup-front.service", "zastup-web-*.service", "apache2", "mariadb"].filter((u) => {
    if (u.includes("*") || !u.startsWith("zastup")) return true;
    return sh("systemctl", ["show", u, "-p", "LoadState", "--value"]).trim() === "loaded";
  }));
  rmSync(ACTIVE, { force: true });
  rmSync(RUN, { recursive: true, force: true });
}

// The websites are open to the internet and this machine holds agents with their keys, so each one runs as the
// user weby without the homes, without Tailscale and without a network. Nothing can send a notification twice.
const CAGE = ["User=weby", "NoNewPrivileges=yes", "ProtectSystem=strict", "ProtectHome=yes", "PrivateTmp=yes", "PrivateDevices=yes",
  "InaccessiblePaths=-/run/tailscale", `ReadWritePaths=${RUN}`, "Restart=on-failure", "RestartSec=2"];
const OFFLINE = ["IPAddressDeny=any", "IPAddressAllow=localhost"];
const NO_LAN = ["IPAddressDeny=100.64.0.0/10 192.168.0.0/16 10.0.0.0/8 172.16.0.0/12 fc00::/7 fe80::/10", "IPAddressAllow=localhost"];
const unit = (name: string, props: string[], cmd: string[]) =>
  sh("systemd-run", ["--quiet", "--collect", `--unit=zastup-${name}`, ...props.flatMap((p) => ["-p", p]), "--", ...cmd]);

async function start() {
  stop();
  const list = webs();
  mkdirSync(RUN, { recursive: true, mode: 0o711 });
  sh("cp", ["-a", "--reflink=auto", `${COPY}/home`, `${COPY}/srv`, RUN]);
  sh("cp", ["-a", "--reflink=auto", `${COPY}/snimky/.`, `${RUN}/home/`]);
  for (const f of readdirSync(`${RUN}/home/.config`)) { // settings may name the home folder of hp in full
    const file = `${RUN}/home/.config/${f}`;
    writeFileSync(file, readFileSync(file, "utf8").replaceAll("/home/hp-620/", `${RUN}/home/`));
  }
  sh("chown", ["-R", "weby:weby", `${RUN}/home/.config`]);
  sh("chown", ["weby:weby", `${RUN}/home`]);
  sh("chmod", ["711", `${RUN}/srv`]);

  const site = readFileSync(`${COPY}/etc/spevnik.conf`, "utf8");
  writeFileSync("/etc/apache2/sites-available/zastup.conf",
    site.replaceAll(`*:${SONGBOOK}`, `127.0.0.1:${SONGBOOK + SHIFT}`).replaceAll("/srv/spevnik", `${RUN}/srv/spevnik`));
  sh("systemctl", ["start", "mariadb"]);
  sh("mariadb", [], readFileSync(`${COPY}/etc/spevnik.sql`, "utf8"));
  sh("systemctl", ["start", "apache2"]);

  for (const w of list) try {
    unit(`web-${w.name}`, [
      ...CAGE,
      ...(w.name === "dvoriste-web" ? NO_LAN : OFFLINE), // the home page checks the websites from outside
      `Environment=HOME=${RUN}/home`,
      ...Object.entries(w.env).map(([k, v]) => `Environment="${k}=${v}"`),
      ...w.envFiles.map((f) => `EnvironmentFile=${f}`),
      ...(w.cwd ? [`WorkingDirectory=${w.cwd}`] : []),
      ...(w.memory ? [`MemoryMax=${w.memory}`] : []),
    ], w.cmd);
  } catch (e) {
    console.error(`${w.name}: ${(e as Error).message}`); // the other websites go on
  }
  // 8017 is eSYST social: it is not copied, the front says so instead of a Cloudflare error.
  unit("front", [...CAGE, ...OFFLINE], [NODE, `${LIB}/front.ts`, ...[SONGBOOK, 8017, ...list.flatMap((w) => w.ports)].map(String)]);
  return list;
}

async function ask(port: number) {
  const path = START[port] ?? "/";
  const need200 = port in START;
  const expect = EXPECT[port];
  for (let i = 0; i < 40; i++) {
    const code = await fetch(`http://127.0.0.1:${port}${path}`, {
      redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { "x-forwarded-proto": "https" },
    })
      .then(async (r) => {
        if (need200 && r.status !== 200) { await r.body?.cancel(); return 0; }
        if (expect) {
          const text = await r.text();
          return expect.test(text) ? r.status : 0;
        }
        await r.body?.cancel();
        return r.status;
      })
      .catch(() => 0);
    if (need200 ? code === 200 : code && code < 400) return code;
    await sleep(500);
  }
  return 0;
}

async function check(list: Web[]) {
  const all = [{ name: "spevnik", port: SONGBOOK }, ...list.flatMap((w) => w.ports.map((port) => ({ name: w.name, port })))];
  const seen = new Set(all.map((w) => w.port));
  const missing = REQUIRED_PORTS.filter((p) => !seen.has(p));
  for (const p of missing) console.log(`CHÝBA port ${p}`);
  const codes = await Promise.all(all.map((w) => ask(w.port)));
  all.forEach((w, i) => console.log(`${codes[i] ? "ok" : "NEJDE"} ${w.name} ${w.port} ${codes[i]}`));
  return missing.length + codes.filter((c) => !c).length;
}

async function takeOver() {
  const t = Date.now();
  const list = await start();
  // Connected even when one website fails: the others are still better than an error page.
  const bad = await check(list);
  unit("tunel", ["DynamicUser=yes", `LoadCredential=token:${COPY}/etc/tunnel-token`, "ProtectHome=yes", "InaccessiblePaths=-/run/tailscale",
    "Restart=always", "RestartSec=5"], ["/usr/bin/cloudflared", "--no-autoupdate", "tunnel", "run", "--token-file", "/run/credentials/zastup-tunel.service/token"]);
  writeFileSync(ACTIVE, "");
  console.log(`e540 zastupuje hp, pripravené za ${Math.round((Date.now() - t) / 1000)} s, nejde: ${bad}`);
}

// Cloudflare answers 530 (error 1033) only when no machine is connected to the tunnel. Anything else, also our own
// lost internet, is not a reason to take over.
async function disconnected() {
  const codes = await Promise.all(PROBES.map((u) => fetch(u, { redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { "user-agent": "dvoriste-zastup" } })
    .then(async (r) => (await r.body?.cancel(), r.status), () => 0)));
  return codes.every((c) => c === 530);
}

function hpBack() {
  try {
    return hp(`curl -sf -m 5 http://127.0.0.1:20241/ready >/dev/null
      for p in 8088/index.php 8090/; do curl -sf -m 8 -H 'X-Forwarded-Proto: https' -o /dev/null http://127.0.0.1:$p; done; echo ide`).includes("ide");
  } catch {
    return false;
  }
}

async function watch() {
  const self = (command: string) => sh("/usr/local/sbin/zastup", [command]);
  for (let hits = 0; ; await sleep(10_000)) {
    const active = existsSync(ACTIVE);
    hits = (active ? hpBack() : await disconnected()) ? hits + 1 : 0;
    if (hits < 3) continue;
    hits = 0;
    console.log(active ? "hp je späť, e540 končí" : "Cloudflare nemá spojenie s hp, e540 preberá weby");
    try {
      console.log(self(active ? "vrat" : "prevezmi"));
    } catch (e) {
      console.error(String(e));
    }
  }
}

const command = process.argv[2];
if (command === "kopia") copy();
else if (command === "prevezmi") await takeOver();
else if (command === "vrat") stop();
else if (command === "straz") await watch();
else if (command === "skuska") {
  if (existsSync(ACTIVE)) process.exit(0);
  const old = Date.now() - statSync(`${COPY}/hotova`).mtimeMs;
  const bad = await start().then(check).finally(stop);
  console.log(`skúška hotová, nejde: ${bad}`);
  if (old > 6 * 3_600_000) console.error("kópia z hp je staršia než 6 hodín");
  process.exitCode = bad || old > 6 * 3_600_000 ? 1 : 0;
} else {
  console.error("zastup kopia | skuska | prevezmi | vrat | straz");
  process.exitCode = 2;
}
