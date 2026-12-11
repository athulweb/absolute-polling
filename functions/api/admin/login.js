const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g, "").replace(/\\+/g, "-").replace(/\\//g, "_");
async function hmac(value, secret) { const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return b64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))); }
async function digest(value) { return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))); }
function equal(a, b) { if (a.length !== b.length) return false; let diff = 0; for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]; return diff === 0; }
export async function onRequestPost({ request, env }) {
  if (!env.ADMIN_PASSWORD || !env.ADMIN_SESSION_SECRET) return json({ error: "Admin authentication is not configured." }, 503);
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== new URL(request.url).host) return json({ error: "Forbidden" }, 403);
  let body; try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const supplied = typeof body.password === "string" ? body.password : "";
  if (!equal(await digest(supplied), await digest(env.ADMIN_PASSWORD))) return json({ error: "Incorrect password." }, 401);
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ exp: Date.now() + 8 * 60 * 60 * 1000 })));
  const token = payload + "." + await hmac(payload, env.ADMIN_SESSION_SECRET);
  return json({ ok: true }, 200, { "set-cookie": "ap_admin=" + token + "; Path=/api/admin; Max-Age=28800; Secure; HttpOnly; SameSite=Strict" });
}
