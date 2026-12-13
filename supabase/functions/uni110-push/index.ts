import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const pub = Deno.env.get("VAPID_PUBLIC_KEY")!;
  const priv = Deno.env.get("VAPID_PRIVATE_KEY")!;
  const subject = Deno.env.get("VAPID_SUBJECT") || "mailto:admin@110uni.com";
  if (!url || !serviceKey || !anonKey || !pub || !priv) return json({ error: "Push function secrets are incomplete." }, 500);
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });
  let input: any;
  try { input = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  if (input.action === "subscribe") {
    const sub = input.subscription;
    if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) return json({ error: "Invalid push subscription" }, 400);
    const { error } = await db.from("push_subscriptions").upsert({ endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, user_agent: req.headers.get("user-agent"), updated_at: new Date().toISOString() }, { onConflict: "endpoint" });
    if (error) return json({ error: error.message }, 500);
    return json({ ok: true });
  }

  if (input.action !== "send") return json({ error: "Unknown action" }, 400);
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!bearer) return json({ error: "Admin authentication required" }, 401);
  const authClient = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data: userData, error: authError } = await authClient.auth.getUser(bearer);
  if (authError || !userData.user) return json({ error: "Invalid admin session" }, 401);
  const email = (userData.user.email || "").toLowerCase();
  const allowed = (Deno.env.get("ADMIN_EMAILS") || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
  const hasAdminRole = userData.user.app_metadata?.role === "admin";
  if (!hasAdminRole && (!allowed.length || !allowed.includes(email))) return json({ error: "This account is not allowed to send notifications." }, 403);

  const title = String(input.title || "UNI110").slice(0, 100);
  const body = String(input.body || "").slice(0, 500);
  const targetUrl = String(input.url || "/#news").slice(0, 500);
  if (!body) return json({ error: "Message body is required" }, 400);
  webpush.setVapidDetails(subject, pub, priv);
  const { data: subscriptions, error: readError } = await db.from("push_subscriptions").select("endpoint,p256dh,auth");
  if (readError) return json({ error: readError.message }, 500);
  let sent = 0, failed = 0;
  const stale: string[] = [];
  for (const row of subscriptions || []) {
    try {
      await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, JSON.stringify({ title, body, url: targetUrl, tag: "uni110-" + Date.now() }));
      sent++;
    } catch (err: any) {
      failed++;
      if (err?.statusCode === 404 || err?.statusCode === 410) stale.push(row.endpoint);
    }
  }
  if (stale.length) await db.from("push_subscriptions").delete().in("endpoint", stale);
  await db.from("push_messages").insert({ title, body, target_url: targetUrl, sent_count: sent, failed_count: failed });
  return json({ ok: true, total: (subscriptions || []).length, sent, failed, removedExpired: stale.length });
});
