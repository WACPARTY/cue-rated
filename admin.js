/* Admin desk (#admin): confirm transfers, reveal cues, set payment details.
   Orders flow: awaiting (seats held) -> proof_sent (fan tapped "I've paid") -> paid (admin confirms) or rejected (seats released).
   Only team members (artifact editors / Supabase admins) see this; confirmations are stored where fans can't write. */
(function () {
  const VS = window.VectorStore, S = VS.S, C = window.VECTOR_CONFIG;
  const A = () => window.VectorApp;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const p2 = (n) => String(n).padStart(2, "0");
  let tab = "confirm", armed = null, armTimer = 0, busy = false;

  const TABS = [["confirm", "To confirm"], ["match", "Match statement"], ["awaiting", "Awaiting transfer"], ["paid", "Confirmed"], ["rejected", "Released"], ["cues", "Cues"], ["settings", "Payment settings"]];
  let stmt = "", found = null; // pasted bank statement and what it matched
  const ago = (iso) => { if (!iso) return ""; const m = Math.round((Date.now() - Date.parse(iso)) / 6e4); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; };
  const expired = (o) => o.status === "awaiting" && o.heldUntil && Date.parse(o.heldUntil) < Date.now();
  const amt = (o) => Number(o.amount) || VS.amountOf(o.seats);

  function groups() {
    const g = { confirm: [], awaiting: [], paid: [], rejected: [] };
    (S.orders || []).forEach((o) => { const k = o.status === "proof_sent" ? "confirm" : o.status === "paid" ? "paid" : o.status === "rejected" || o.status === "expired" ? "rejected" : "awaiting"; g[k].push(o); });
    g.confirm.sort((a, b) => Date.parse(a.proofAt || a.at || 0) - Date.parse(b.proofAt || b.at || 0)); // oldest proof first
    ["awaiting", "paid", "rejected"].forEach((k) => g[k].sort((a, b) => Date.parse(b.at || 0) - Date.parse(a.at || 0)));
    return g;
  }

  function buyerMsg(o) {
    const site = location.href.split("#")[0];
    const name = (o.fan && o.fan.name) || o.name || "";
    if (o.status === "paid") return "Hi " + name + ", your payment for CUE-RATED Edition 01 is confirmed. Ticket " + o.code + ", seats " + (o.seats || []).join(", ") + ". Your QR code is here: " + site + "#ticket";
    if (o.status === "proof_sent") return "Hi " + name + ", thanks for sending proof for ticket " + o.code + ". We're checking it now.";
    if (o.status === "rejected") return "Hi " + name + ", we couldn't match a payment to ticket " + o.code + ". If you paid, please send the screenshot here and we'll fix it.";
    return "Hi " + name + ", your seats " + (o.seats || []).join(", ") + " are held under ticket " + o.code + ". Once you transfer " + A().naira(amt(o)) + ", send the screenshot here: " + site + "#ticket";
  }

  function card(o) {
    const f = o.fan || {}, name = f.name || o.name || "No name", phone = f.phone || o.phone || "";
    const k = o.code;
    const ex = expired(o);
    const when = o.status === "proof_sent" ? "Proof " + ago(o.proofAt) : o.status === "paid" ? "Confirmed " + ago(o.payment && o.payment.at) : o.status === "rejected" ? "Released " + ago(o.payment && o.payment.at) : "Reserved " + ago(o.at);
    const btn = (act, label, cls) => '<button class="adm-btn ' + (cls || "") + '" type="button" data-adm="' + act + '" data-code="' + esc(k) + '">' + (armed === act + ":" + k ? "Tap again to " + label.toLowerCase() : label) + "</button>";
    const acts = o.status === "proof_sent" ? btn("paid", "Confirm paid", "go") + btn("rejected", "Reject")
      : o.status === "awaiting" ? btn("paid", "Confirm paid", ex ? "" : "go") + btn("release", ex ? "Release seats" : "Release", ex ? "go" : "")
      : o.status === "rejected" ? btn("paid", "Confirm anyway") : "";
    const c = o.claim || {}, short = c.amount && Number(c.amount) < amt(o);
    const claim = o.status === "proof_sent" || c.name ? '<div class="adm-claim' + (short ? " bad" : "") + '"><span>Says they sent</span><b>' + esc(c.name || "No name given") + (c.bank ? " · " + esc(c.bank) : "") + (c.amount ? " · " + A().naira(c.amount) : "") + "</b>" + (short ? "<em>Less than the order total</em>" : "") + "</div>" : "";
    const wa = "";
    return '<article class="adm-card' + (ex ? " ex" : "") + '" data-search="' + esc((k + " " + name + " " + phone + " " + (o.seats || []).join(" ") + " " + (o.section || "")).toLowerCase()) + '">' +
      '<div class="adm-top"><b class="adm-code">' + esc(k) + '</b><span class="adm-amt">' + A().naira(amt(o)) + "</span></div>" +
      '<div class="adm-who"><b>' + esc(name) + "</b>" + (phone ? '<a href="tel:' + esc(phone.replace(/[^\d+]/g, "")) + '">' + esc(phone) + "</a>" : "") + (f.email || o.email ? "<span>" + esc(f.email || o.email) + "</span>" : "") + "</div>" +
      '<div class="adm-meta"><span>' + (o.section ? (o.qty + " × " + (o.sectionName || o.section)) : ((o.seats || []).length + " seat" + ((o.seats || []).length === 1 ? "" : "s") + ": " + esc((o.seats || []).join(", ")))) + "</span><span>" + esc(when) + (ex ? " · hold ran out" : "") + "</span></div>" +
      claim + '<div class="adm-acts">' + acts + wa + "</div></article>";
  }

  function ordersTab(list, empty) {
    return '<label class="adm-search"><span class="sr">Search orders</span><input data-admin-q placeholder="Search name, phone, code or seat" autocomplete="off"></label>' +
      (list.length ? '<div class="adm-list">' + list.map(card).join("") + "</div>" : '<p class="adm-empty">' + empty + "</p>");
  }

  function cuesTab() {
    const m = VS.merged(), cur = m.curator;
    const f = (name, label, val, ph) => '<label>' + label + '<input name="' + name + '" value="' + esc(val) + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : "") + "></label>";
    const top = (n) => Object.entries(S.cueGuesses[n] || {}).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s, c]) => esc(s) + " (" + c + ")").join(", ");
    return '<form class="form adm-cur" data-adm-form="curator"><h2>The curator</h2><div class="grid2">' + f("name", "Name", cur.name) + f("line", "One line about them", cur.line) + '</div><button class="btn hot" type="submit">Save curator</button></form>' +
      '<p class="soft" style="margin:22px 0 10px">A cue goes live on the site the moment it has a title. Leave the title empty to keep it locked.</p>' +
      m.cues.map((c) => '<form class="form adm-cue' + (c.title ? " live" : "") + '" data-adm-form="cue" data-n="' + c.n + '"><div class="adm-cue-h"><b>Cue ' + p2(c.n) + "</b><span>" + (c.title ? "Live" : "Locked") + " · " + (S.cueHype[c.n] || 0) + " hyped" + (top(c.n) ? " · Top guesses: " + top(c.n) : "") + "</span></div>" +
        '<div class="grid2">' + f("title", "Track title", c.title, "Empty = locked") + f("ft", "Featuring", c.ft || "") + f("reveal", "Reveal date (e.g. 8 Dec)", c.reveal) + f("link", "Listen link (optional)", c.link || "", "https://") + "</div>" +
        '<label>' + esc(cur.name || "Curator") + "’s note (why this track)<textarea name=\"note\" rows=\"2\">" + esc(c.note || "") + '</textarea></label><button class="btn" type="submit">Save cue ' + p2(c.n) + "</button></form>").join("");
  }

  // Paste transactions from the bank app or statement. Every VTV- reference found is matched to its order and checked against the amount.
  function matchStatement(text) {
    const orders = S.orders || [], out = [];
    const lines = String(text || "").split(/\r?\n/);
    const seen = new Set();
    lines.forEach((line, i) => {
      const ctx = [lines[i - 1] || "", line, lines[i + 1] || ""].join(" ");
      (line.toUpperCase().match(/VTV[\s-]?[A-Z0-9]{6}/g) || []).forEach((raw) => {
        const code = "VTV-" + raw.toUpperCase().replace(/^VTV[\s-]?/, "");
        if (seen.has(code)) return; seen.add(code);
        const o = orders.find((x) => x.code === code);
        const nums = (ctx.match(/\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d{4,}(?:\.\d{2})?/g) || []).map((n) => Number(n.replace(/,/g, ""))).filter((n) => n >= 500 && n < 1e8);
        const paid = o ? nums.find((n) => n >= amt(o)) : null;
        out.push({ code, o, paid, nums, kind: !o ? "unknown" : o.status === "paid" ? "done" : paid ? "ok" : "short" });
      });
    });
    return out;
  }
  function matchTab() {
    const rows = found || [], ok = rows.filter((r) => r.kind === "ok");
    const label = { ok: "Matched", short: "Amount looks short", unknown: "No order with this reference", done: "Already confirmed" };
    return '<form class="form" data-adm-form="match"><p class="soft">Copy the incoming transfers from the GRAP Entertainment Access account (bank app, internet banking or a statement) and paste them here. Every reference like VTV-AB12CD is matched to its order and checked against the amount.</p>' +
      '<label>Bank transactions<textarea name="stmt" rows="7" placeholder="28/11/2026  NIP TRF FROM ADA OBI  VTV-AB12CD  40,000.00">' + esc(stmt) + '</textarea></label><button class="btn hot" type="submit">Find matches</button></form>' +
      (found ? '<div class="adm-match"><p class="soft" style="margin:16px 0 10px">' + rows.length + " reference" + (rows.length === 1 ? "" : "s") + " found, " + ok.length + " ready to confirm.</p>" +
        rows.map((r) => '<div class="adm-mrow ' + r.kind + '"><b>' + esc(r.code) + "</b><span>" + (r.o ? esc((r.o.fan && r.o.fan.name) || r.o.name || "") + " · owes " + A().naira(amt(r.o)) + (r.paid ? " · paid " + A().naira(r.paid) : r.nums.length ? " · saw " + r.nums.map((n) => A().naira(n)).join(", ") : "") : "") + "</span><em>" + label[r.kind] + "</em></div>").join("") +
        (ok.length ? '<button class="btn hot" type="button" data-adm="match-confirm" style="margin-top:14px">' + (armed === "match-confirm" ? "Tap again to confirm " + ok.length : "Confirm " + ok.length + " matched order" + (ok.length === 1 ? "" : "s")) + "</button>" : "") + "</div>" : "");
  }

  function settingsTab() {
    const p = VS.merged().payment;
    const f = (name, label, val, type) => '<label>' + label + '<input name="' + name + '" ' + (type ? 'type="' + type + '" ' : "") + 'value="' + esc(/^\[.*\]$/.test(val) ? "" : val) + '"></label>';
    return '<form class="form" data-adm-form="payment"><p class="soft">Fans see these on the payment screen, with their own reference to put in the narration.</p><div class="grid2">' +
      f("bank", "Bank", p.bank) + f("accountName", "Account name", p.accountName) + f("accountNumber", "Account number", p.accountNumber) +
      f("holdHours", "Hold seats for (hours)", p.holdHours, "number") + f("confirmHours", "We confirm within (shown to fans)", p.confirmHours) +
      '</div><button class="btn hot" type="submit">Save payment settings</button></form>';
  }

  function page(noteHtml) {
    if (S.offline) return '<header class="page-head"><h1>Admin</h1><p class="soft">The orders desk switches on once Vector’s database (Supabase) is connected. Until then, orders and payment screenshots arrive on WhatsApp: confirm them there and reply with seat numbers.</p></header>';
    if (!S.canEdit) return '<header class="page-head"><h1>Admin</h1><p class="soft">For Vector’s team. Sign in with your authorised team account to confirm payments.</p></header>' +
      '<form class="form" data-admin-auth style="max-width:480px"><label>Email address<input name="email" type="email" placeholder="Enter your authorised team email" autocomplete="username" required></label><label>Password<input name="password" type="password" minlength="8" autocomplete="current-password" required></label><div class="row"><button class="btn hot" type="submit" data-auth-action="signin">Sign in</button><button class="btn" type="submit" data-auth-action="signup">Create team account</button></div><p class="small soft" data-auth-message role="status">Authorised team accounts only. Vector and Fawole can create accounts using their own email addresses. Confirm the email link before signing in if requested.</p></form>';
    const g = groups(), paid = g.paid, revenue = paid.reduce((a, o) => a + amt(o), 0), seats = paid.reduce((a, o) => a + (o.seats || []).length, 0);
    const count = { confirm: g.confirm.length, awaiting: g.awaiting.length, paid: paid.length, rejected: g.rejected.length };
    const body = tab === "cues" ? cuesTab() : tab === "settings" ? settingsTab() : tab === "match" ? matchTab()
      : tab === "confirm" ? ordersTab(g.confirm, "No proofs waiting. New ones land here when a fan taps “I’ve paid”.")
      : tab === "awaiting" ? ordersTab(g.awaiting, "No one is mid-transfer.")
      : tab === "paid" ? ordersTab(paid, "No confirmed tickets yet.") : ordersTab(g.rejected, "Nothing released.");
    return '<header class="page-head"><h1>Admin</h1><div class="row"><button class="btn" type="button" data-adm="test-email">Send test email</button><a class="btn" href="#door">Door check-in</a><a class="btn" href="#backstage">Backstage</a><button class="btn" type="button" data-adm="csv">Export orders</button><button class="btn" type="button" data-adm="signout">Sign out</button></div></header>' + (noteHtml || "") +
      '<div class="adm-stats"><div class="hot"><b>' + count.confirm + "</b>to confirm</div><div><b>" + count.awaiting + "</b>awaiting transfer</div><div><b>" + A().naira(revenue) + "</b>confirmed</div><div><b>" + seats + "</b>seats sold</div></div>" +
      '<nav class="adm-tabs" role="tablist">' + TABS.map(([k, l]) => '<button role="tab" type="button" aria-selected="' + (tab === k) + '" data-adm-tab="' + k + '">' + l + (count[k] !== undefined ? " <i>" + count[k] + "</i>" : "") + "</button>").join("") + "</nav>" +
      '<div class="adm-body">' + body + "</div>";
  }

  const find = (code) => (S.orders || []).find((o) => o.code === code);
  document.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-adm-tab]");
    if (t) { tab = t.getAttribute("data-adm-tab"); A().render(); return; }
    const b = e.target.closest("[data-adm]"); if (!b || busy) return;
    const act = b.getAttribute("data-adm"), code = b.getAttribute("data-code");
    if (act === "test-email") {
      busy = true; b.disabled = true;
      try { const result = await VS.sendAdminTestEmail(); A().flash({ text: "Test email accepted by Resend for " + result.recipient + ". Check the inbox and spam folder." }); }
      catch (err) { A().flash({ text: (err && err.message) || "Test email failed. Check the email service configuration.", bad: true }); }
      busy = false; A().render(); return;
    }
    if (act === "signout") { try { await VS.adminSignOut(); A().flash({ text: "Signed out." }); } catch (err) { A().flash({ text: err.message || "Couldn’t sign out.", bad: true }); } A().render(); return; }
    if (act === "csv") {
      const rows = [["code", "status", "name", "phone", "email", "seats", "amount", "reserved", "proof", "confirmed"]].concat((S.orders || []).map((o) => [o.code, o.status, (o.fan && o.fan.name) || o.name, (o.fan && o.fan.phone) || o.phone, (o.fan && o.fan.email) || o.email, (o.seats || []).join(" "), amt(o), o.at, o.proofAt, o.payment && o.payment.at]));
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([rows.map((r) => r.map((c) => '"' + String(c || "").replace(/"/g, '""') + '"').join(",")).join("\n")], { type: "text/csv" })); a.download = "cue-rated-orders.csv"; a.click(); return;
    }
    if (act === "match-confirm") {
      if (armed !== "match-confirm") { armed = "match-confirm"; clearTimeout(armTimer); armTimer = setTimeout(() => { armed = null; A().render(); }, 3500); A().render(); return; }
      armed = null; busy = true; let n = 0;
      try { for (const r of (found || []).filter((x) => x.kind === "ok")) { await VS.decide(r.o, "paid"); n++; } A().flash({ text: n + " order" + (n === 1 ? "" : "s") + " confirmed. Their QR tickets are live." }); }
      catch (err) { A().flash({ text: (n ? n + " confirmed, then: " : "") + ((err && err.message) || "Couldn’t save."), bad: true }); }
      busy = false; found = matchStatement(stmt); A().render(); return;
    }
    const o = find(code); if (!o) return;
    const key = act + ":" + code;
    if (armed !== key) { armed = key; clearTimeout(armTimer); armTimer = setTimeout(() => { armed = null; A().render(); }, 3500); A().render(); return; } // two taps for anything that moves money or seats
    armed = null; busy = true;
    try {
      if (act === "release") await VS.release(o); else await VS.decide(o, act);
      A().flash({ text: act === "paid" ? o.code + " confirmed. Their QR is live. Tap WhatsApp to tell them." : o.code + " released. Seats are back on sale." });
      if (act === "paid") tab = tab === "rejected" ? "paid" : tab;
    } catch (err) { A().flash({ text: (err && err.message) || "Couldn’t save. Try again.", bad: true }); }
    busy = false; A().render();
  });
  document.addEventListener("input", (e) => {
    const q = e.target.closest("[data-admin-q]"); if (!q) return;
    const v = q.value.trim().toLowerCase();
    document.querySelectorAll(".adm-card").forEach((c) => { c.hidden = v && !c.getAttribute("data-search").includes(v); });
  });
  document.addEventListener("submit", async (e) => {
    const authForm = e.target.closest("form[data-admin-auth]");
    if (authForm) {
      e.preventDefault(); e.stopImmediatePropagation();
      const d = Object.fromEntries(new FormData(authForm).entries());
      const action = e.submitter && e.submitter.getAttribute("data-auth-action");
      const message = authForm.querySelector("[data-auth-message]");
      authForm.querySelectorAll("button").forEach((b) => { b.disabled = true; });
      try {
        if (action === "signup") await VS.adminSignUp(d.email.trim(), d.password);
        else await VS.adminSignIn(d.email.trim(), d.password);
        A().render();
      } catch (err) {
        if (message) message.textContent = err.message || "Couldn’t complete sign-in.";
        authForm.querySelectorAll("button").forEach((b) => { b.disabled = false; });
      }
      return;
    }
    const form = e.target.closest("form[data-adm-form]"); if (!form) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const kind = form.getAttribute("data-adm-form"), d = Object.fromEntries(new FormData(form).entries());
    try {
      if (kind === "payment") {
        await VS.saveConfig({ payment: { bank: d.bank.trim(), accountName: d.accountName.trim(), accountNumber: d.accountNumber.replace(/\s/g, ""), holdHours: Number(d.holdHours) || 24, confirmHours: d.confirmHours.trim() || "a few hours" } });
        A().flash({ text: "Payment settings saved. Fans see them now." });
      }
      if (kind === "match") { stmt = d.stmt || ""; found = matchStatement(stmt); A().render(); return; }
      if (kind === "curator") { await VS.saveConfig({ curator: { name: d.name.trim(), line: d.line.trim() } }); A().flash({ text: "Curator saved." }); }
      if (kind === "cue") {
        const n = Number(form.getAttribute("data-n"));
        const cues = VS.merged().cues.map((c) => (c.n === n ? { n, title: d.title.trim(), ft: d.ft.trim(), reveal: d.reveal.trim() || c.reveal, link: d.link.trim(), note: d.note.trim() } : { n: c.n, title: c.title || "", ft: c.ft || "", reveal: c.reveal, link: c.link || "", note: c.note || "" }));
        await VS.saveConfig({ cues });
        A().flash({ text: d.title.trim() ? "Cue " + p2(n) + " is live: " + d.title.trim() + "." : "Cue " + p2(n) + " saved (still locked)." });
      }
    } catch (err) { A().flash({ text: (err && err.message) || "Couldn’t save.", bad: true }); }
    A().render();
  }, true);

  window.VectorAdmin = { page };
})();
