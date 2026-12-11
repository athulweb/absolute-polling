const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g, "").replace(/\\+/g, "-").replace(/\\//g, "_");
async function hmac(value, secret) { const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return b64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))); }
async function authorised(request, env) {
  const token = request.headers.get("cookie")?.split(";").map(x => x.trim()).find(x => x.startsWith("ap_admin="))?.slice(9);
  if (!token || !env.ADMIN_SESSION_SECRET) return false;
  const [payload, signature] = token.split(".");
  if (!payload || !signature || signature !== await hmac(payload, env.ADMIN_SESSION_SECRET)) return false;
  try { return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))).exp > Date.now(); } catch { return false; }
}
export async function onRequestGet({ request, env }) {
  if (!await authorised(request, env)) return json({ error: "Please sign in." }, 401);
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) return json({ error: "Analytics is not configured." }, 503);
  const response = await fetch(env.SUPABASE_URL.replace(/\\/$/, "") + "/rest/v1/rpc/admin_analytics_stats", {
    method: "POST",
    headers: { "apikey": env.SUPABASE_SECRET_KEY, "content-type": "application/json" },
    body: "{}"
  });
  if (!response.ok) return json({ error: "Could not load analytics." }, 502);
  return json(await response.json());
}
export async function onRequestDelete({ request }) {
  const cookie = request.headers.get("cookie") || "";
  return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json", "cache-control": "no-store", "set-cookie": "ap_admin=; Path=/api/admin; Max-Age=0; Secure; HttpOnly; SameSite=Strict" } });
}
