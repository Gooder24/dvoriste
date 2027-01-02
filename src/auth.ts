// Login to /stroje with a name and password. The password lives on hp only as a scrypt hash in data/login.json,
// set on /stroje/heslo (from a machine on the tailnet, or signed in with the old password) or with
// `node src/heslo.ts <meno>` on hp; the server reads that file at every login, so a new password needs no restart
// and logs every open session out. A session is a signed cookie valid for 30 days.
import { randomBytes, scrypt, createHmac, timingSafeEqual } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const hashOf = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
export type Login = { user: string; salt: string; hash: string };

export const COOKIE = "dvoriste";
const DAYS = 30;

export function makeAuth(dataDir: string) {
  const loginFile = join(dataDir, "login.json");
  const keyFile = join(dataDir, "session.key");
  mkdirSync(dataDir, { recursive: true });
  let key: Buffer;
  try {
    key = readFileSync(keyFile);
  } catch {
    key = randomBytes(32);
    writeFileSync(keyFile, key, { mode: 0o600 });
  }

  const login = (): Login | null => {
    try {
      const l = JSON.parse(readFileSync(loginFile, "utf8")) as Record<string, unknown> | null;
      const { user, salt, hash } = l ?? {};
      if (typeof user !== "string" || !user || typeof salt !== "string" || typeof hash !== "string") return null;
      return /^[0-9a-f]{32}$/.test(salt) && /^[0-9a-f]{64}$/.test(hash) ? { user, salt, hash } : null;
    } catch {
      return null;
    }
  };
  // Signed with the password hash too, so setting a new password ends every session.
  const sign = (l: Login, exp: number) => createHmac("sha256", key).update(`${l.user}\n${exp}\n${l.hash}`).digest("base64url");
  const same = (a: string, b: string) => {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
  };

  const session = (l: Login) => {
    const exp = Math.floor(Date.now() / 1000) + DAYS * 86400;
    return `${COOKIE}=${exp}.${sign(l, exp)}; Path=/stroje; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;
  };

  // Login tries per address (a successful one is forgotten): five in 15 minutes and the address waits until the oldest one is 15 minutes old.
  const fails = new Map<string, number[]>();
  const recent = (ip: string) => (fails.get(ip) ?? []).filter((t) => Date.now() - t < 15 * 60_000);

  // Tickets already used, until they would have expired anyway.
  const used = new Map<string, number>();
  const stamp = (l: Login, body: string) => createHmac("sha256", key).update(`vstup\n${body}\n${l.hash}`).digest("base64url");

  return {
    /** A ticket that signs a browser in once, within a minute: the server gives it only to a trusted machine on the
     *  tailnet, whose browser then carries it to the public address. Null before the first password. */
    ticket(): string | null {
      const l = login();
      const body = `${Date.now() + 60_000}.${randomBytes(12).toString("base64url")}`;
      return l ? `${body}.${stamp(l, body)}` : null;
    },

    /** The Set-Cookie value for a good ticket, null for a false, late or used one. */
    redeem(ticket: string): string | null {
      const l = login();
      const [exp = "", nonce = "", sig = ""] = ticket.split(".");
      const body = `${exp}.${nonce}`;
      for (const [n, t] of used) if (t < Date.now()) used.delete(n);
      if (!l || !same(sig, stamp(l, body)) || Number(exp) < Date.now() || used.has(nonce)) return null;
      used.set(nonce, Number(exp));
      return session(l);
    },

    /** The signed-in name, or null. */
    user(cookieHeader: string | undefined): string | null {
      const raw = cookieHeader?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
      const l = login();
      if (!raw || !l) return null;
      const parts = raw.split(".");
      const [exp, sig] = parts;
      if (parts.length !== 2 || !exp || !sig || !/^\d+$/.test(exp) || Number(exp) * 1000 < Date.now()) return null;
      return same(sig, sign(l, Number(exp))) ? l.user : null;
    },

    /** A Set-Cookie value on success, "wait" when the address tried too often, null on a wrong name or password. */
    async attempt(ip: string, user: string, password: string): Promise<string | "wait" | null> {
      const tries = recent(ip);
      if (tries.length >= 5) return "wait";
      // The try counts before the slow hash, so parallel requests cannot all pass the check above at once.
      if (fails.size > 10_000) fails.clear();
      fails.set(ip, [...tries, Date.now()]);
      const l = login();
      const hash = await hashOf(password, Buffer.from(l?.salt ?? "00".repeat(16), "hex"), 32);
      if (l && same(user, l.user) && timingSafeEqual(hash, Buffer.from(l.hash, "hex"))) {
        fails.delete(ip);
        return session(l);
      }
      return null;
    },

    /** The name that is set now, or null before the first password. */
    current: () => login()?.user ?? null,

    /** Stores a new name and password; every open session ends. Returns the cookie of a new session. */
    async set(user: string, password: string) {
      const l = await newLogin(user, password);
      writeFileSync(loginFile, JSON.stringify(l) + "\n", { mode: 0o600 });
      return session(l);
    },

    logout: () => `${COOKIE}=; Path=/stroje; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
  };
}

export async function newLogin(user: string, password: string): Promise<Login> {
  const salt = randomBytes(16);
  return { user, salt: salt.toString("hex"), hash: (await hashOf(password, salt, 32)).toString("hex") };
}

export const loginPath = (dataDir: string) => join(dataDir, "login.json");
export const dataDirOf = (db: string) => dirname(db);
