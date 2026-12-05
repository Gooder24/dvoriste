// Cloudflare Access guards /stroje at the edge; this re-checks its signed token so the page stays private
// even if a request reaches the origin some other way.
const TEAM = "https://dvoriste.cloudflareaccess.com";
const AUD = "cc70bc9731a4c5beeb81140cd507dba66ad7a87dddc88ce6345118a2f4c732d3";

type Jwk = JsonWebKey & { kid: string };
let keys = new Map<string, CryptoKey>();
let fetchedAt = 0; // last attempt, successful or not
let pending: Promise<Map<string, CryptoKey>> | null = null;

async function fetchKeys() {
  const res = await fetch(`${TEAM}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(10_000) });
  const body = (await res.json()) as { keys: Jwk[] };
  const byKid = new Map<string, CryptoKey>();
  for (const k of body.keys) {
    byKid.set(k.kid, await crypto.subtle.importKey("jwk", k, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
  }
  return byKid;
}

// Keys are kept for an hour; an unknown kid refetches them at most once a minute, counting failed and
// concurrent attempts as one, so forged tokens cannot make requests call Cloudflare.
async function loadKeys(force: boolean) {
  if (pending) return pending;
  const age = Date.now() - fetchedAt;
  if (age < 60_000 || (!force && keys.size && age < 3_600_000)) return keys;
  fetchedAt = Date.now();
  pending = fetchKeys()
    .then((k) => (keys = k))
    .catch((e: unknown) => {
      console.error("Access certs fetch failed", e);
      return keys;
    })
    .finally(() => (pending = null));
  return pending;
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
    let key = (await loadKeys(false)).get(header.kid);
    key ??= (await loadKeys(true)).get(header.kid);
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
