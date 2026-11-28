// Supabase Edge Function: confirms Paystack payments, marks orders paid, emails the QR ticket.
// Deploy:  supabase functions deploy paystack-webhook --no-verify-jwt
// Secrets: supabase secrets set PAYSTACK_SECRET_KEY=sk_live_... RESEND_API_KEY=re_... TICKET_FROM="Vector <tickets@yourdomain>" SITE_URL=https://yourdomain
// Paystack Dashboard > Settings > API Keys & Webhooks: webhook URL = https://<project-ref>.functions.supabase.co/paystack-webhook
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import QRCode from "npm:qrcode@1.5.3";

const secret = Deno.env.get("PAYSTACK_SECRET_KEY")!;
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

async function hmacSha512(key: string, body: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function emailTicket(code: string) {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return; // email not set up yet; ticket still shows on the site
  const { data: order } = await supabase.from("orders").select("code, seat_ids, user_id, email_sent_at").eq("code", code).single();
  if (!order || order.email_sent_at) return;
  const { data: fan } = await supabase.from("fans").select("name, email").eq("user_id", order.user_id).single();
  if (!fan?.email) return;
  const png: Uint8Array = await QRCode.toBuffer("VECTOR:" + code, { width: 600, margin: 2, errorCorrectionLevel: "M" });
  const b64 = btoa(String.fromCharCode(...png));
  const site = Deno.env.get("SITE_URL") ?? "";
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: Deno.env.get("TICKET_FROM"),
      to: fan.email,
      subject: `Your Vector ticket ${code}`,
      html: `<p>${fan.name}, you're in.</p><p><strong>Ticket ${code}</strong><br>Seats: ${order.seat_ids.join(", ")}</p>
             <p>Show the attached QR code at the door. You can also open it on <a href="${site}/#ticket">${site}</a> on the phone you bought with.</p>
             <p>The energy still lives.</p>`,
      attachments: [{ filename: `vector-ticket-${code}.png`, content: b64 }],
    }),
  });
  if (res.ok) await supabase.from("orders").update({ email_sent_at: new Date().toISOString() }).eq("code", code);
  else console.error("email failed", await res.text());
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");
  const body = await req.text();
  const signature = req.headers.get("x-paystack-signature") ?? "";
  if ((await hmacSha512(secret, body)) !== signature) return new Response("bad signature", { status: 401 });

  const event = JSON.parse(body);
  if (event.event !== "charge.success") return new Response("ignored");
  const { reference, amount, currency } = event.data;
  if (currency !== "NGN") return new Response("wrong currency", { status: 400 });

  const { error } = await supabase.rpc("mark_paid", { order_code: reference, ref: String(event.data.id), paid_kobo: amount });
  if (error) { console.error(error); return new Response(error.message, { status: 500 }); } // Paystack retries on non-200

  try { await emailTicket(reference); } catch (e) { console.error("email step", e); }
  return new Response("paid");
});
