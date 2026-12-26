// Reads the systemd user units of hp and says how each website is run on e540: the same command from a copied
// folder, on its port + 10000 (front.ts holds the original port). A new website on hp needs no change here.
export const SHIFT = 10_000;

export type Web = {
  name: string;
  port: number;
  ports: number[];
  cwd: string | null;
  env: Record<string, string>;
  envFiles: string[];
  cmd: string[];
  memory: string | null;
};
export type Paths = { home: string; srv: string; node: string };

const HOME_DIR = /%h\/([\w][\w.-]*)/g; // folders of the websites, not .local or .config
const SRV_DIR = /\/srv\/([\w][\w.-]*)/g;

export function parseUnit(name: string, text: string, paths: Paths): Web | null {
  const place = (s: string) =>
    // in one pass: the new paths contain /srv/ themselves
    s.replace(/%h\/\.local\/bin\/node|%h|\/srv\//g, (m) => (m === "%h" ? paths.home : m === "/srv/" ? `${paths.srv}/` : paths.node));
  const values = (key: string) =>
    text.split("\n").filter((l) => l.startsWith(`${key}=`)).map((l) => l.slice(key.length + 1).trim());

  const env: Record<string, string> = {};
  for (const pair of values("Environment")) {
    const at = pair.indexOf("=");
    env[pair.slice(0, at)] = pair.slice(at + 1);
  }
  let exec = values("ExecStart")[0] ?? "";
  let ports: number[] = [];
  if (env.PARTSHEET_SITES) {
    const shifted: string[] = [];
    for (const item of env.PARTSHEET_SITES.split(",").map((s) => s.trim()).filter(Boolean)) {
      const i = item.indexOf(":");
      const p = Number(item.slice(0, i));
      if (!p) return null;
      ports.push(p);
      shifted.push(`${p + SHIFT}${item.slice(i)}`);
    }
    env.PARTSHEET_SITES = shifted.join(",");
  } else {
    const port = Number(env.PORT ?? /http\.server (\d+)/.exec(exec)?.[1]);
    if (!port) return null; // a backup, a sync: not a website
    ports = [port];
    if (env.PORT) env.PORT = String(port + SHIFT);
    else exec = exec.replace(`http.server ${port}`, `http.server ${port + SHIFT}`);
  }
  if (!ports.length) return null;
  // Addresses of hp in the tailnet do not exist here; what listens there is for Karchi only.
  if (env.HOSTS) env.HOSTS = "127.0.0.1";
  delete env.ADMIN;
  for (const key of Object.keys(env)) env[key] = place(env[key]!);
  return {
    name,
    port: ports[0]!,
    ports,
    cwd: values("WorkingDirectory").map(place)[0] ?? null,
    env,
    envFiles: values("EnvironmentFile").map(place),
    cmd: place(exec).split(/\s+/),
    memory: values("MemoryMax")[0] ?? null,
  };
}

// What to copy from hp: the folders the unit names.
export function foldersOf(text: string) {
  const all = (re: RegExp) => [...new Set([...text.replace(/^Description=.*$/gm, "").matchAll(re)].map((m) => m[1]!))];
  return { home: all(HOME_DIR), srv: all(SRV_DIR) };
}

/** Fails loudly if two units (or two entries of one multi-site unit) claim the same port. */
export function assertUniquePorts(list: Web[]) {
  const owners = new Map<number, string>();
  for (const w of list) {
    for (const p of w.ports) {
      const prev = owners.get(p);
      if (prev) throw new Error(`duplicitný port ${p} v jednotkách ${prev} a ${w.name}`);
      owners.set(p, w.name);
    }
  }
}
