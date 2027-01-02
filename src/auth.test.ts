// Tests for the /stroje login: `node --test src/auth.test.ts` (or `bun run test`). Every test gets its own temporary
// data directory, so the real data/login.json and data/session.key are never read; time moves by mocking Date.now.
import { after, afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COOKIE, makeAuth, newLogin } from "./auth.ts";

const MIN = 60_000;
const DAY = 86_400_000;
const dirs: string[] = [];
let now = Date.UTC(2026, 11, 7, 12);

beforeEach(() => {
  now = Date.UTC(2026, 11, 7, 12);
  mock.method(Date, "now", () => now);
});
afterEach(() => mock.restoreAll());
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** An auth over a fresh directory, with the name "karchi" and the password "spravne-heslo" already set. */
async function setup() {
  const dir = mkdtempSync(join(tmpdir(), "dvoriste-auth-"));
  dirs.push(dir);
  writeFileSync(join(dir, "login.json"), JSON.stringify(await newLogin("karchi", "spravne-heslo")));
  return { dir, auth: makeAuth(dir) };
}

/** The `dvoriste=…` part of a Set-Cookie value, as a browser sends it back. */
const cookieOf = (setCookie: string) => setCookie.split(";")[0]!;

test("the right name and password give a Set-Cookie with HttpOnly, Secure and SameSite=Lax", async () => {
  const { auth } = await setup();
  const c = await auth.attempt("1.2.3.4", "karchi", "spravne-heslo");
  assert.equal(typeof c, "string");
  assert.ok(c!.startsWith(`${COOKIE}=`));
  for (const attr of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/stroje", `Max-Age=${30 * 86400}`]) {
    assert.ok(c!.split("; ").includes(attr), `${attr} missing in ${c}`);
  }
});

test("a wrong password or a wrong name gives null", async () => {
  const { auth } = await setup();
  assert.equal(await auth.attempt("1.2.3.4", "karchi", "zle-heslo"), null);
  assert.equal(await auth.attempt("1.2.3.4", "niekto", "spravne-heslo"), null);
});

test("the sixth try from one address within 15 minutes waits, even with the right password", async () => {
  const { auth } = await setup();
  for (let i = 0; i < 5; i++) {
    assert.equal(await auth.attempt("1.2.3.4", "karchi", "zle"), null, `try ${i + 1}`);
    now += MIN;
  }
  assert.equal(await auth.attempt("1.2.3.4", "karchi", "spravne-heslo"), "wait");
  // Another address is not affected.
  assert.equal(typeof (await auth.attempt("5.6.7.8", "karchi", "spravne-heslo")), "string");
});

test("a successful login resets the count of failed tries", async () => {
  const { auth } = await setup();
  for (let i = 0; i < 4; i++) assert.equal(await auth.attempt("1.2.3.4", "karchi", "zle"), null);
  assert.equal(typeof (await auth.attempt("1.2.3.4", "karchi", "spravne-heslo")), "string");
  for (let i = 0; i < 5; i++) assert.equal(await auth.attempt("1.2.3.4", "karchi", "zle"), null, `try ${i + 1} after the reset`);
  assert.equal(await auth.attempt("1.2.3.4", "karchi", "zle"), "wait");
});

test("the address may try again once the oldest try is 15 minutes old", async () => {
  const { auth } = await setup();
  const start = now;
  for (let i = 0; i < 5; i++) assert.equal(await auth.attempt("1.2.3.4", "karchi", "zle"), null);
  now = start + 15 * MIN - 1;
  assert.equal(await auth.attempt("1.2.3.4", "karchi", "spravne-heslo"), "wait");
  now = start + 15 * MIN;
  assert.equal(typeof (await auth.attempt("1.2.3.4", "karchi", "spravne-heslo")), "string");
});

test("user() returns the name for a valid session and null without a cookie", async () => {
  const { auth } = await setup();
  const c = cookieOf((await auth.attempt("1.2.3.4", "karchi", "spravne-heslo")) as string);
  assert.equal(auth.user(c), "karchi");
  assert.equal(auth.user(`theme=dark; ${c}; x=1`), "karchi");
  assert.equal(auth.user(undefined), null);
  assert.equal(auth.user("theme=dark"), null);
});

test("a changed signature or expiry gives null", async () => {
  const { auth } = await setup();
  const c = cookieOf((await auth.attempt("1.2.3.4", "karchi", "spravne-heslo")) as string);
  const [exp, sig] = c.slice(COOKIE.length + 1).split(".") as [string, string];
  const flipped = (sig[0] === "A" ? "B" : "A") + sig.slice(1);
  assert.equal(auth.user(`${COOKIE}=${exp}.${flipped}`), null);
  assert.equal(auth.user(`${COOKIE}=${Number(exp) + 86400}.${sig}`), null);
  assert.equal(auth.user(`${COOKIE}=${exp}`), null);
  assert.equal(auth.user(`${COOKIE}=${exp}.${sig}.x`), null);
});

test("a session lasts 30 days: valid on day 29, null after 31 days", async () => {
  const { auth } = await setup();
  const c = cookieOf((await auth.attempt("1.2.3.4", "karchi", "spravne-heslo")) as string);
  const start = now;
  now = start + 29 * DAY;
  assert.equal(auth.user(c), "karchi");
  now = start + 31 * DAY;
  assert.equal(auth.user(c), null);
});

test("a session from another server key is not valid", async () => {
  const a = await setup();
  const b = await setup();
  // The same login.json on both, only session.key differs.
  writeFileSync(join(b.dir, "login.json"), readFileSync(join(a.dir, "login.json")));
  const c = cookieOf((await a.auth.attempt("1.2.3.4", "karchi", "spravne-heslo")) as string);
  assert.equal(b.auth.user(c), null);
});

test("set() of a new password ends the old session, and the new cookie and password work", async () => {
  const { auth } = await setup();
  const old = cookieOf((await auth.attempt("1.2.3.4", "karchi", "spravne-heslo")) as string);
  assert.equal(auth.user(old), "karchi");
  const fresh = cookieOf(await auth.set("karchi", "nove-heslo-123"));
  assert.equal(auth.user(old), null);
  assert.equal(auth.user(fresh), "karchi");
  assert.equal(await auth.attempt("1.2.3.4", "karchi", "spravne-heslo"), null);
  assert.equal(typeof (await auth.attempt("1.2.3.4", "karchi", "nove-heslo-123")), "string");
  assert.equal(auth.current(), "karchi");
});

test("a damaged login.json gives null from attempt and user without throwing", async () => {
  const { dir, auth } = await setup();
  const file = join(dir, "login.json");
  const good = await newLogin("karchi", "spravne-heslo");
  for (const bad of [
    JSON.stringify({ ...good, salt: "abc" }), // salt not 32 hex characters
    JSON.stringify({ ...good, salt: "Z".repeat(32) }),
    JSON.stringify({ ...good, hash: "00" }),
    JSON.stringify({ ...good, user: "" }),
    "null",
    "{not json",
  ]) {
    writeFileSync(file, bad);
    assert.equal(await auth.attempt(`ip-${bad.length}`, "karchi", "spravne-heslo"), null, bad);
    assert.equal(auth.current(), null, bad);
  }
});

test("before the first password nobody can sign in", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dvoriste-auth-"));
  dirs.push(dir);
  const auth = makeAuth(dir);
  assert.equal(auth.current(), null);
  assert.equal(await auth.attempt("1.2.3.4", "", ""), null);
  assert.equal(auth.user(`${COOKIE}=9999999999.abc`), null);
});

test("logout() clears the cookie with the same attributes", async () => {
  const { auth } = await setup();
  const out = auth.logout();
  assert.ok(out.startsWith(`${COOKIE}=;`));
  for (const attr of ["Max-Age=0", "HttpOnly", "Secure", "SameSite=Lax", "Path=/stroje"]) assert.ok(out.split("; ").includes(attr));
});

test("a ticket signs in once, within a minute, and not after a new password or a change of it", async () => {
  const { auth } = await setup();
  const good = auth.ticket()!;
  assert.equal(auth.user(cookieOf(auth.redeem(good)!)), "karchi");
  assert.equal(auth.redeem(good), null);
  const late = auth.ticket()!;
  now += 61_000;
  assert.equal(auth.redeem(late), null);
  const [exp, nonce, sig] = auth.ticket()!.split(".");
  assert.equal(auth.redeem(`${Number(exp) + 1}.${nonce}.${sig}`), null);
  assert.equal(auth.redeem(`${exp}.${nonce}x.${sig}`), null);
  for (const bad of ["", "..", "a.b.c", `${exp}.${nonce}`]) assert.equal(auth.redeem(bad), null);
  const old = auth.ticket()!;
  await auth.set("karchi", "ine-spravne-heslo");
  assert.equal(auth.redeem(old), null);
});
