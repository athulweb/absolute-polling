const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
async function sha256(value) { return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))); }
export async function onRequestPost({ request, env }) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY || !env.VISITOR_HASH_SALT) return json({ error: "Analytics is not configured." }, 503);
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== new URL(request.url).host) return json({ error: "Forbidden" }, 403);
  let visitorId = request.headers.get("cookie")?.split(";").map(x => x.trim()).find(x => x.startsWith("ap_vid="))?.slice(7);
  const isNew = !visitorId || !/^[a-f0-9-]{36}$/i.test(visitorId);
  if (isNew) visitorId = crypto.randomUUID();
  const cf = request.cf || {};
  const countryCode = String(cf.country || "XX").slice(0, 2).toUpperCase();
  let countryName = countryCode;
  try { countryName = new Intl.DisplayNames(["en"], { type: "region" }).of(countryCode) || countryCode; } catch {}
  const region = String(cf.region || "Unknown").slice(0, 100);
  const visitorHash = await sha256(visitorId + ":" + env.VISITOR_HASH_SALT);
  const today = new Date().toISOString().slice(0, 10);
  const endpoint = env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/site_visitor_daily?on_conflict=visitor_hash,visited_on";
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "apikey": env.SUPABASE_SECRET_KEY, "content-type": "application/json", "prefer": "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify({ visitor_hash: visitorHash, visited_on: today, country_code: countryCode, country_name: countryName, region })
  });
  if (!response.ok) return json({ error: "Could not record visit." }, 502);
  return json({ ok: true }, 200, isNew ? { "set-cookie": "ap_vid=" + visitorId + "; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax" } : {});
}
