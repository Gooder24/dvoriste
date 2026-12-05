// Cloudflare Access guards /stroje at the edge; this re-checks its signed token so the page stays private
// even if a request reaches the origin some other way.
const TEAM = "https://dvoriste.cloudflareaccess.com";
const AUD = "cc70bc9731a4c5beeb81140cd507dba66ad7a87dddc88ce6345118a2f4c732d3";

type Jwk = JsonWebKey & { kid: string };
let keys = new Map<string, CryptoKey>();
let okAt = 0; // last successful fetch: keys are trusted for an hour after it
let triedAt = 0; // last attempt, successful or not: at most one a minute
let pending: Promise<unknown> | null = null;

async function fetchKeys() {
  const res = await fetch(`${TEAM}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`certs ${res.status}`);
  const body = (await res.json()) as { keys?: Jwk[] };
  if (!body.keys?.length) throw new Error("certs without keys");
  const byKid = new Map<string, CryptoKey>();
  for (const k of body.keys) {
    if (!k.kid) continue;
    byKid.set(k.kid, await crypto.subtle.importKey("jwk", k, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
  }
  if (!byKid.size) throw new Error("certs without usable keys");
  return byKid;
}

// One fetch at a time and at most one a minute, failed or not, so forged tokens cannot make requests call
// Cloudflare. While Cloudflare is down the last good keys stay in use.
function refresh() {
  if (pending) return pending;
  if (Date.now() - triedAt < 60_000) return Promise.resolve();
  triedAt = Date.now();
  pending = fetchKeys()
    .then((k) => {
      keys = k;
      okAt = Date.now();
    })
    .catch((e: unknown) => console.error("Access certs fetch failed", e))
    .finally(() => (pending = null));
  return pending;
}

async function keyFor(kid: string) {
  const known = keys.get(kid);
  if (known && Date.now() - okAt < 3_600_000) return known;
  await refresh();
  return keys.get(kid);
}

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const json = (s: string): unknown => JSON.parse(new TextDecoder().decode(b64url(s)));

// The signed-in email, or null when the request carries no valid Access token for this app.
export async function accessEmail(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  const [h, p, sig] = token.split(".");
  if (!h || !p || !sig) return null;
  try {
    const header = json(h) as { kid?: string; alg?: string };
    if (header.alg !== "RS256" || !header.kid) return null;
    const key = await keyFor(header.kid);
    if (!key) return null;
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(sig), new TextEncoder().encode(`${h}.${p}`));
    if (!valid) return null;
    const claims = json(p) as { aud?: string | string[]; exp?: number; iss?: string; email?: string };
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!aud.includes(AUD) || claims.iss !== TEAM || !claims.exp || claims.exp * 1000 < Date.now()) return null;
    return claims.email ?? "";
  } catch {
    return null;
  }
}
