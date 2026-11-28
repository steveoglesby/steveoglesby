// Verifies the Cloudflare Access token that sits in front of /team.
// Returns the signed-in email, or null if the token is missing or invalid.

const CERT_TTL_MS = 60 * 60 * 1000;
let certCache = { domain: null, keys: null, fetchedAt: 0 };

function base64url(text) {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

function decodeJson(part) {
  return JSON.parse(new TextDecoder().decode(base64url(part)));
}

async function accessKeys(teamDomain, refresh) {
  const fresh = Date.now() - certCache.fetchedAt < CERT_TTL_MS;
  if (!refresh && fresh && certCache.domain === teamDomain) return certCache.keys;
  const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Access certs: HTTP ${res.status}`);
  const { keys } = await res.json();
  certCache = { domain: teamDomain, keys, fetchedAt: Date.now() };
  return keys;
}

export async function verifyAccessToken(token, { teamDomain, audience }) {
  const parts = (token || "").split(".");
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, signaturePart] = parts;

  let header, payload;
  try {
    header = decodeJson(headerPart);
    payload = decodeJson(payloadPart);
  } catch {
    return null;
  }
  if (header.alg !== "RS256") return null;

  // Access rotates its keys; refetch once if the token's key isn't cached.
  let jwk = (await accessKeys(teamDomain, false)).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await accessKeys(teamDomain, true)).find((k) => k.kid === header.kid);
  if (!jwk) return null;

  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    base64url(signaturePart),
    new TextEncoder().encode(`${headerPart}.${payloadPart}`)
  );
  if (!valid) return null;

  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  const now = Date.now() / 1000;
  if (!audiences.includes(audience)) return null;
  if (payload.iss !== `https://${teamDomain}`) return null;
  if (typeof payload.exp !== "number" || payload.exp < now) return null;
  if (typeof payload.nbf === "number" && payload.nbf > now + 60) return null;
  return typeof payload.email === "string" ? payload.email : null;
}

export function accessToken(request) {
  const header = request.headers.get("Cf-Access-Jwt-Assertion");
  if (header) return header;
  const cookie = request.headers.get("Cookie") || "";
  const match = /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(cookie);
  return match ? match[1] : null;
}
