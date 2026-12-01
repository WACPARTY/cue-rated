import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "https://vector.wacpeople.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: cors });

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return json(401, { error: "Authentication required" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const resendKey = Deno.env.get("RESEND_API_KEY");
  if (!resendKey) return json(503, { error: "Email service is not configured" });

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json(401, { error: "Invalid session" });

  let payload: { event?: string; order_code?: string };
  try { payload = await req.json(); } catch { return json(400, { error: "Invalid JSON" }); }
  const event = payload.event;
  const orderCode = String(payload.order_code || "").trim().toUpperCase();

  if (event === "admin_test") {
    const { data: role, error: roleError } = await userClient.rpc("my_role");
    if (roleError || role !== "admin") return json(403, { error: "Administrator access required" });
    const testRecipient = "Fawolepeters@gmail.com";
    const send = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": `Bearer ${resendKey}`, "Content-Type": "application/json", "Idempotency-Key": `cue-rated:admin-test:${crypto.randomUUID()}` },
      body: JSON.stringify({ from: "CUE-RATED Tickets <tickets@vector.wacpeople.com>", to: [testRecipient], subject: "CUE-RATED — email test successful",
        html: `<!doctype html><html><head><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><style>@font-face{font-family:Archivo;src:url(https://vector.wacpeople.com/fonts/archivo.woff2) format("woff2");font-weight:100 900}</style></head><body style="margin:0;padding:0;background:#b81226;font-family:Archivo,Arial,Helvetica,sans-serif;color:#fff"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#b81226;padding:32px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#b81226"><tr><td style="background:#b81226;color:#f3ec0a;padding:28px 30px 24px;border-bottom:3px solid #f3ec0a"><div style="font-size:13px;font-weight:900;letter-spacing:4px">VECTOR PRESENTS</div><div style="font-family:Archivo,Arial,sans-serif;font-size:40px;line-height:1;font-weight:300;letter-spacing:-2px;margin-top:10px;color:#f3ec0a"><span style="font-weight:300">CUE-</span><strong style="font-weight:900">RATED</strong></div><div style="font-size:12px;font-weight:800;letter-spacing:3px;margin-top:8px">BY YOU · EDITION 01</div></td></tr><tr><td style="padding:34px 30px 14px"><div style="font-size:12px;font-weight:800;letter-spacing:3px;color:#f3ec0a">SYSTEM CHECK</div><h1 style="font-size:32px;line-height:1.08;margin:12px 0 18px;color:#fff">Email delivery is working.</h1><p style="font-size:16px;line-height:1.7;margin:0;color:#fff">This is a controlled test from the CUE-RATED admin desk. Your branded email template is now active.</p><div style="margin:26px 0;padding:18px;border:1px solid #f3ec0a;background:#9f1021"><div style="font-size:11px;font-weight:800;letter-spacing:2px;color:#f3ec0a">SENDER</div><div style="font-size:15px;font-weight:700;margin-top:7px;color:#fff">tickets@vector.wacpeople.com</div><div style="font-size:11px;font-weight:800;letter-spacing:2px;color:#f3ec0a;margin-top:18px">RECIPIENT</div><div style="font-size:15px;font-weight:700;margin-top:7px;color:#fff">Fawolepeters@gmail.com</div></div><p style="font-size:13px;line-height:1.6;color:#fff1a6;margin:0">No booking was created and no customer ticket was changed.</p></td></tr><tr><td style="padding:22px 30px 30px;border-top:1px solid #f3ec0a"><div style="font-size:12px;font-weight:800;letter-spacing:2px;color:#f3ec0a">1 JANUARY 2027 · J. RANDLE CENTRE · LAGOS</div><div style="font-size:12px;color:#fff1a6;margin-top:12px">HOLD THE BUTTON. MAKE NOISE.</div></td></tr></table></td></tr></table></body></html>`,
        text: "CUE-RATED BY YOU · EDITION 01\n\nEmail delivery is working. This is a controlled test from the CUE-RATED admin desk. Your branded email template is now active.\n\nSender: tickets@vector.wacpeople.com\nRecipient: Fawolepeters@gmail.com\n\nNo booking was created and no customer ticket was changed.\n\n1 January 2027 · J. Randle Centre · Lagos. HOLD THE BUTTON. MAKE NOISE." }),
    });
    const response = await send.json().catch(() => ({}));
    if (!send.ok) return json(502, { error: "Email provider rejected the test message" });
    return json(200, { ok: true, test: true, recipient: testRecipient, resend_id: response.id || null });
  }
  if (!["booking_received", "payment_proof_received", "payment_confirmed"].includes(event || "") || !/^VTV-[A-Z0-9]{6}$/.test(orderCode)) {
    return json(400, { error: "Invalid event or order reference" });
  }

  const { data: order, error: orderError } = await adminClient
    .from("orders").select("id,user_id,code,seat_ids,amount_kobo,status,section_id,quantity")
    .eq("code", orderCode).maybeSingle();
  if (orderError || !order) return json(404, { error: "Order not found" });

  const isOwner = order.user_id === userData.user.id;
  let isAdmin = false;
  if (!isOwner || event === "payment_confirmed") {
    const { data } = await userClient.rpc("my_role");
    isAdmin = data === "admin";
  }
  if (event === "payment_confirmed") {
    if (!isAdmin || order.status !== "paid") return json(403, { error: "Only an admin can send a confirmed ticket" });
  } else if (!isOwner) {
    return json(403, { error: "This order does not belong to this account" });
  }

  if (event === "payment_proof_received" && !["proof_sent", "paid"].includes(order.status)) {
    return json(409, { error: "Payment proof has not been recorded" });
  }
  if (event === "booking_received" && !["pending_payment", "proof_sent", "paid"].includes(order.status)) {
    return json(409, { error: "Order is not active" });
  }

  const { data: fan, error: fanError } = await adminClient
    .from("fans").select("name,email").eq("user_id", order.user_id).maybeSingle();
  if (fanError || !fan?.email) return json(422, { error: "Customer email is missing" });

  const { data: existing } = await adminClient.from("email_notifications")
    .select("status").eq("order_id", order.id).eq("event", event).maybeSingle();
  if (existing?.status === "sent") return json(200, { ok: true, already_sent: true });

  const { error: logError } = await adminClient.from("email_notifications").upsert({
    order_id: order.id, user_id: order.user_id, event, status: "pending", error: null,
  }, { onConflict: "order_id,event" });
  if (logError) return json(500, { error: "Could not record email attempt" });

  const site = "https://vector.wacpeople.com/#ticket";
  const name = esc(fan.name || "there");
  const code = esc(order.code);
  const amount = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(Number(order.amount_kobo || 0) / 100);
  const item = order.section_id
    ? `${Number(order.quantity || 1)} × ${({ F: "Front", M: "Main", B: "Back" } as Record<string,string>)[order.section_id] || "Ticket"}`
    : `Seat(s): ${(order.seat_ids || []).join(", ")}`;

  let subject = "";
  let heading = "";
  let message = "";
  if (event === "booking_received") {
    subject = "We’ve received your CUE-RATED booking";
    heading = "Your booking is in.";
    message = `We’ve reserved your place for CUE-RATED by You: Edition 01. Your reference is <strong>${code}</strong>. ${esc(item)} · ${amount}. Complete payment using the details shown on the ticket page.`;
  } else if (event === "payment_proof_received") {
    subject = "Your CUE-RATED payment proof has been received";
    heading = "We’ve received your payment details.";
    message = `Thanks for submitting your transfer details for booking <strong>${code}</strong>. Our team will review the payment and email you once it is confirmed.`;
  } else {
    subject = "Your CUE-RATED ticket is confirmed";
    heading = "You’re confirmed.";
    message = `Your payment is confirmed. Your booking reference is <strong>${code}</strong>. ${esc(item)} · ${amount}. Open your ticket page to view your QR code and keep it ready for entry.`;
  }

  const safeItem = esc(item);
  const html = `<!doctype html><html><head><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><style>@font-face{font-family:Archivo;src:url(https://vector.wacpeople.com/fonts/archivo.woff2) format("woff2");font-weight:100 900}</style></head><body style="margin:0;padding:0;background:#b81226;font-family:Archivo,Arial,Helvetica,sans-serif;color:#fff"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#b81226;padding:28px 10px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#b81226"><tr><td style="background:#b81226;color:#f3ec0a;padding:28px 30px 24px;border-bottom:3px solid #f3ec0a"><div style="font-size:12px;font-weight:900;letter-spacing:4px">VECTOR PRESENTS</div><div style="font-family:Archivo,Arial,sans-serif;font-size:40px;line-height:1;font-weight:300;letter-spacing:-2px;margin-top:10px;color:#f3ec0a"><span style="font-weight:300">CUE-</span><strong style="font-weight:900">RATED</strong></div><div style="font-size:12px;font-weight:800;letter-spacing:3px;margin-top:8px">BY YOU · EDITION 01</div></td></tr><tr><td style="padding:32px 30px 12px"><div style="font-size:11px;font-weight:900;letter-spacing:3px;color:#f3ec0a">YOUR CUE-RATED UPDATE</div><h1 style="font-size:32px;line-height:1.08;margin:12px 0 20px;color:#fff">${heading}</h1><p style="font-size:16px;line-height:1.6;margin:0 0 14px;color:#fff">Hi ${name},</p><p style="font-size:15px;line-height:1.75;margin:0;color:#fff">${message}</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:26px 0;background:#9f1021;border:1px solid #f3ec0a"><tr><td style="padding:18px 20px"><div style="font-size:10px;font-weight:900;letter-spacing:2px;color:#f3ec0a">YOUR BOOKING</div><div style="font-size:22px;font-weight:900;color:#fff;margin-top:8px">${code}</div><div style="font-size:14px;line-height:1.6;color:#fff;margin-top:8px">${safeItem}<br>${esc(amount)}</div></td></tr></table><table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:26px 0 18px"><tr><td bgcolor="#f3ec0a" style="padding:0"><a href="${site}" style="display:inline-block;padding:16px 24px;background:#f3ec0a;color:#b81226;text-decoration:none;font-size:14px;font-weight:900;letter-spacing:1px">OPEN MY TICKET&nbsp; →</a></td></tr></table><p style="font-size:12px;line-height:1.6;color:#fff1a6;margin:0">Keep this email for your records. Your ticket page contains your QR code for entry.</p></td></tr><tr><td style="padding:24px 30px 30px;border-top:1px solid #f3ec0a"><div style="font-size:12px;font-weight:900;letter-spacing:2px;color:#f3ec0a">1 JANUARY 2027 · J. RANDLE CENTRE · LAGOS</div><div style="font-size:12px;color:#fff1a6;margin-top:10px">HOLD THE BUTTON. MAKE NOISE.</div><div style="font-size:11px;color:#fff1a6;margin-top:18px">CUE-RATED by You · Official ticket communication</div></td></tr></table></td></tr></table></body></html>`;

  const idem = `cue-rated:${order.id}:${event}`;
  const send = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": `Bearer ${resendKey}`, "Content-Type": "application/json", "Idempotency-Key": idem },
    body: JSON.stringify({
      from: "CUE-RATED Tickets <tickets@vector.wacpeople.com>",
      to: [fan.email], subject, html,
      text: `${heading}\n\nHi ${fan.name || "there"},\n\n${message.replace(/<[^>]*>/g, "")}\n\nView your ticket: ${site}\n\nCUE-RATED by You · Edition 01 · 1 January 2027 · J. Randle Centre, Lagos`,
    }),
  });

  const response = await send.json().catch(() => ({}));
  if (!send.ok) {
    await adminClient.from("email_notifications").update({ status: "failed", error: String(response.message || response.name || "Resend error").slice(0, 500) })
      .eq("order_id", order.id).eq("event", event);
    return json(502, { error: "Email provider rejected the message" });
  }

  await adminClient.from("email_notifications").update({
    status: "sent", resend_id: response.id || null, sent_at: new Date().toISOString(), error: null,
  }).eq("order_id", order.id).eq("event", event);
  return json(200, { ok: true, event });
});
