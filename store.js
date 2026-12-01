// Data layer. One interface, three backends:
//  - "live"    : Supabase (production, public fans) — used when supabaseUrl is set
//  - "preview" : claude.ai artifact database (team review link, shared between viewers)
//  - "local"   : this browser only (fallback when neither is available)
(function () {
  const C = window.VECTOR_CONFIG;
  const listeners = new Set();

  const S = {
    mode: "loading",
    uid: null,
    canEdit: false,
    config: {},          // overrides from the database
    votes: [],           // [{uid, songs:[], ticket:boolean}]
    seatsTaken: {},      // seatId -> true
    pulse: [],           // [{uid, joined, voted, ticket}]
    energy: [],          // [{uid, n}] hold-to-charge counts per fan
    voems: [],           // [{id, n, title, lines:[], date, audio}]
    checkins: {},        // code -> true (preview) for the door page
    verified: true,      // phone verified (live mode with requirePhoneCode only)
    myFan: null,
    myTicket: null,
    myVote: null,
    myPayment: null,     // admin's verdict on my order: {status:'paid'|'rejected', at}
    orders: [],          // admin only: every order with its fan and payment status
    cueGuesses: {},      // n -> {song: count}
    cueHype: {},         // n -> count
    myGuesses: {},       // n -> song
    myHype: {},          // n -> true
    error: null,
    stale: false,
  };

  const emit = () => listeners.forEach((fn) => { try { fn(S); } catch (e) { console.error(e); } });

  // ---------- helpers ----------
  const code = () => "VTV-" + Math.random().toString(36).slice(2, 8).toUpperCase();
  const now = () => new Date().toISOString();
  const cleanPhone = (p) => String(p || "").replace(/[^\d+]/g, "");

  function merged() {
    const o = S.config || {};
    return {
      event: Object.assign({}, C.event, o.event || {}),
      vote: Object.assign({}, C.vote, o.vote || {}),
      unlock: Object.assign({}, C.unlock, o.unlock || {}),
      prices: Object.assign({}, Object.fromEntries((C.sections || []).filter((x) => x.price).map((x) => [x.id, x.price])), o.prices || {}),
      extraSongs: Array.isArray(o.extraSongs) ? o.extraSongs : [],
      revealed: o.revealed || "",
      milestones: Array.isArray(o.milestones) && o.milestones.length ? o.milestones : C.milestones,
      payment: Object.assign({}, C.payment, o.payment || {}),
      curator: Object.assign({}, C.curator, o.curator || {}),
      cues: C.cues.map((c) => Object.assign({}, c, ((o.cues || []).find((x) => x && x.n === c.n)) || {})),
    };
  }

  function tally() {
    const t = {};
    for (const v of S.votes) for (const s of v.songs || []) t[s] = (t[s] || 0) + 1;
    return t;
  }

  // Crowd energy: every hold = 1, joining = 5, voting = 5, a ticket = 20.
  function meter() {
    let n = 0;
    for (const p of S.pulse) n += (p.joined ? 5 : 0) + (p.voted ? 5 : 0) + (p.ticket ? 20 : 0);
    for (const e of S.energy) n += Number(e.n) || 0;
    return n;
  }
  // One status for every backend: awaiting -> proof_sent -> paid (or rejected / expired)
  function ticketStatus(t, pay) {
    if (!t) return null;
    if (pay && (pay.status === "paid" || pay.status === "rejected")) return pay.status;
    if (t.status === "paid" || t.status === "rejected" || t.status === "expired" || t.status === "proof_sent") return t.status;
    return "awaiting";
  }
  function amountOf(seats) { const p = merged().prices; return (seats || []).reduce((a, id) => a + (Number(p[id.split("-")[0]]) || 0), 0); }
  function stats(guessDocs, hypeDocs, uid) {
    const g = {}, h = {}, mg = {}, mh = {};
    guessDocs.forEach((d) => Object.entries(d.g || {}).forEach(([n, song]) => { if (!song) return; g[n] = g[n] || {}; g[n][song] = (g[n][song] || 0) + 1; if (d.uid === uid) mg[n] = song; }));
    hypeDocs.forEach((d) => Object.entries(d.h || {}).forEach(([n, on]) => { if (!on) return; h[n] = (h[n] || 0) + 1; if (d.uid === uid) mh[n] = true; }));
    S.cueGuesses = g; S.cueHype = h; S.myGuesses = mg; S.myHype = mh;
  }
  function myEnergy() { const e = S.energy.find((x) => x.uid === S.uid); return e ? Number(e.n) || 0 : 0; }

  function picksAllowed() {
    const v = merged().vote;
    return S.myTicket ? v.ticketPicks : v.fanPicks;
  }

  // ---------- backend: artifact database (preview) ----------
  const artifact = {
    db: null, user: null,
    async init() {
      if (!window.claude || !window.claude.use) return false;
      const timeout = new Promise((r) => setTimeout(() => r(null), 10000));
      const db = await Promise.race([window.claude.use("db"), timeout]);
      if (!db) return false;
      const user = await Promise.race([window.claude.use("user"), timeout]);
      this.db = db; this.user = user;
      S.uid = user ? await user.id() : null;
      S.canEdit = user ? !!(await user.canEdit()) : false;
      if (!S.uid) return false;
      this.listen();
      return true;
    },
    listen() {
      const db = this.db, uid = S.uid;
      let loaded = false;
      const t = setTimeout(() => { if (!loaded) { S.stale = true; emit(); } }, 10000);
      const done = (snap) => { if (snap && snap.metadata && !snap.metadata.fromCache) { loaded = true; clearTimeout(t); S.stale = false; } };
      const err = (e) => { S.error = e && e.code; emit(); };
      db.doc("config/main").onSnapshot((d) => { done(d); S.config = d.exists ? d.data() : {}; emit(); }, err);
      db.collection("votes").onSnapshot((q) => { done(q); S.votes = q.docs.map((d) => Object.assign({ uid: d.id }, d.data())); S.myVote = S.votes.find((v) => v.uid === uid) || null; emit(); }, err);
      db.collection("seats").onSnapshot((q) => { done(q); const m = {}; q.docs.forEach((d) => { const x = d.data(); if (x && x.owner) m[d.id] = true; }); S.seatsTaken = m; emit(); }, err);
      db.collection("pulse").onSnapshot((q) => { done(q); S.pulse = q.docs.map((d) => Object.assign({ uid: d.id }, d.data())); stats(S.pulse, S.pulse, uid); emit(); }, err);
      db.collection("energy").onSnapshot((q) => { done(q); S.energy = q.docs.map((d) => Object.assign({ uid: d.id }, d.data())); emit(); }, err);
      db.collection("voems").onSnapshot((q) => { done(q); S.voems = q.docs.map((d) => Object.assign({ id: d.id }, d.data())).sort((a, b) => (b.n || 0) - (a.n || 0)); emit(); }, err);
      db.doc("fans/" + uid).onSnapshot((d) => { S.myFan = d.exists ? d.data() : null; emit(); }, err);
      if (S.canEdit) db.collection("checkins").onSnapshot((q) => { const m = {}; q.docs.forEach((d) => { m[d.id] = d.data(); }); S.checkins = m; emit(); }, err);
      db.doc("tickets/" + uid).onSnapshot((d) => { S.myTicket = d.exists ? d.data() : null; emit(); }, err);
      // Admin verdicts live in config/verdicts (everyone reads, only the team writes), keyed by anonymous user id, never by ticket code.
      let T = [], P = {}, F = {};
      const join = () => { if (S.canEdit) S.orders = T.map((t) => Object.assign({}, t, { fan: F[t.uid] || {}, payment: P[t.uid] || null, status: ticketStatus(t, P[t.uid]) })); emit(); };
      db.doc("config/verdicts").onSnapshot((d) => { P = d.exists ? Object.assign({}, d.data()) : {}; S.myPayment = P[uid] || null; join(); }, err);
      if (S.canEdit) {
        db.collection("tickets").onSnapshot((q) => { T = q.docs.map((d) => Object.assign({ uid: d.id }, d.data())); join(); }, err);
        db.collection("fans").onSnapshot((q) => { F = {}; q.docs.forEach((d) => { F[d.id] = d.data(); }); join(); }, err);
      }
    },
    async pulse(patch) {
      const ref = this.db.doc("pulse/" + S.uid);
      const cur = await ref.get();
      const next = Object.assign({}, cur.exists ? cur.data() : {}, patch);
      await ref.set(next);
    },
    async saveConfig(patch) {
      const ref = this.db.doc("config/main");
      const cur = await ref.get();
      await ref.set(Object.assign({}, cur.exists ? cur.data() : {}, patch));
    },
    async join(fan) {
      await this.db.doc("fans/" + S.uid).set(fan);
      await this.pulse({ joined: true });
    },
    async reserve(seatIds, fan) {
      const st = ticketStatus(S.myTicket, S.myPayment);
      if (st === "paid" || st === "proof_sent") throw new Error("You already have an order in. To add seats, message us on WhatsApp.");
      if (st === "rejected" || st === "expired") { await this.db.doc("tickets/" + S.uid).delete(); S.myTicket = null; }
      const won = [];
      for (const id of seatIds) {
        const ref = this.db.doc("seats/" + id);
        const lease = await ref.acquire({ holder: S.uid, ttlMs: 5000 });
        if (!lease.acquired) continue;
        const cur = await ref.get();
        const body = cur.exists ? cur.data() : null;
        if (body && body.owner && body.owner !== S.uid) continue;
        await ref.set({ owner: S.uid, at: now() });
        won.push(id);
      }
      if (!won.length) throw new Error("Those seats were just taken. Pick others.");
      const prev = S.myTicket && S.myTicket.seats ? S.myTicket.seats : [];
      const seats = prev.concat(won), hold = Number(merged().payment.holdHours) || 24;
      const ticket = { code: (S.myTicket && S.myTicket.code) || code(), seats, amount: amountOf(seats), name: fan.name, phone: fan.phone, email: fan.email || "", status: "awaiting", at: (S.myTicket && S.myTicket.at) || now(), heldUntil: new Date(Date.now() + hold * 36e5).toISOString() };
      await this.db.doc("tickets/" + S.uid).set(ticket);
      if (!S.myFan) await this.db.doc("fans/" + S.uid).set(fan);
      await this.pulse({ ticket: true, joined: true });
      return { ticket, missed: seatIds.filter((s) => !won.includes(s)) };
    },
    async vote(songs) {
      await this.db.doc("votes/" + S.uid).set({ songs, ticket: !!S.myTicket, at: now() });
      await this.pulse({ voted: true });
    },
    async charge() {
      const ref = this.db.doc("energy/" + S.uid);
      const cur = await ref.get();
      const n = (cur.exists ? Number(cur.data().n) || 0 : 0) + 1;
      await ref.set({ n, at: now() });
    },
    async saveVoem(v) {
      const id = v.id || "v" + String(v.n).padStart(3, "0");
      await this.db.doc("voems/" + id).set({ n: v.n, title: v.title, lines: v.lines, date: v.date, audio: v.audio || "" });
    },
    async deleteVoem(id) { await this.db.doc("voems/" + id).delete(); },
    async claimPaid(claim) {
      if (!S.myTicket) throw new Error("No order on this device.");
      await this.db.doc("tickets/" + S.uid).set(Object.assign({}, S.myTicket, { status: "proof_sent", proofAt: now(), claim: Object.assign({}, claim, { at: now() }) }));
    },
    async verdict(o, v) {
      const ref = this.db.doc("config/verdicts"), cur = await ref.get(), all = Object.assign({}, cur.exists ? cur.data() : {});
      all[o.uid] = Object.assign({ at: now() }, v); await ref.set(all);
    },
    async decide(o, status) {
      await this.verdict(o, { status, amount: o.amount || amountOf(o.seats) });
      if (status === "rejected") for (const id of o.seats || []) { const r = this.db.doc("seats/" + id), c = await r.get(); if (c.exists && c.data().owner === o.uid) await r.delete(); }
      if (status === "paid") for (const id of o.seats || []) await this.db.doc("seats/" + id).set({ owner: o.uid, at: now(), paid: true });
    },
    async release(o) { // hold ran out with no proof: free the seats, close the order
      for (const id of o.seats || []) { const r = this.db.doc("seats/" + id), c = await r.get(); if (c.exists && c.data().owner === o.uid) await r.delete(); }
      await this.verdict(o, { status: "rejected", reason: "expired" });
    },
    async guess(n, song) {
      const me = S.pulse.find((p) => p.uid === S.uid) || {}, g = Object.assign({}, me.g || {});
      g[n] = song; await this.pulse({ g });
    },
    async hype(n) {
      const me = S.pulse.find((p) => p.uid === S.uid) || {}, h = Object.assign({}, me.h || {});
      h[n] = !h[n]; await this.pulse({ h });
    },
    async checkIn(code) {
      code = String(code || "").trim().toUpperCase();
      const t = await this.db.collection("tickets").where("code", "==", code).get();
      if (t.empty) return { ok: false, reason: "No ticket with that code." };
      const ticket = t.docs[0].data(), vd = await this.db.doc("config/verdicts").get(), pay = vd.exists ? (vd.data() || {})[t.docs[0].id] : null;
      if (!pay || pay.status !== "paid") return { ok: false, reason: "Not paid yet. Confirm the payment in Admin first." };
      const ref = this.db.doc("checkins/" + code);
      const cur = await ref.get();
      if (cur.exists) return { ok: false, already: true, reason: "Already checked in at " + new Date(cur.data().at).toLocaleTimeString("en-GB"), ticket };
      await ref.set({ at: now(), seats: ticket.seats || [] });
      return { ok: true, ticket };
    },
    async listFans() {
      const q = await this.db.collection("fans").get();
      const t = await this.db.collection("tickets").get();
      const tickets = {};
      t.docs.forEach((d) => { tickets[d.id] = d.data(); });
      return q.docs.map((d) => Object.assign({ uid: d.id, ticket: tickets[d.id] || null }, d.data()));
    },
  };

  // ---------- backend: Supabase (production) ----------
  const live = {
    sb: null,
    async init() {
      if (!C.supabaseUrl || !C.supabaseAnonKey) return false;
      const mod = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
      this.sb = mod.createClient(C.supabaseUrl, C.supabaseAnonKey);
      let { data: { session } } = await this.sb.auth.getSession();
      if (!session) { const r = await this.sb.auth.signInAnonymously(); if (r.error) throw r.error; session = r.data.session; }
      S.uid = session.user.id;
      S.verified = !C.requirePhoneCode || !!session.user.phone_confirmed_at;
      const { data: role } = await this.sb.rpc("my_role");
      S.canEdit = role === "admin";
      await this.refresh();
      setInterval(() => this.refresh(), 15000);
      return true;
    },
    async adminSignIn(email, password) {
      const { error } = await this.sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      const { data: role, error: roleError } = await this.sb.rpc("my_role");
      if (roleError) throw roleError;
      const userResult = await this.sb.auth.getUser();
      S.uid = userResult.data.user.id;
      S.canEdit = role === "admin";
      if (!S.canEdit) { await this.sb.auth.signOut(); throw new Error("This account is not authorised for the CUE-RATED admin desk."); }
      await this.refresh(); emit();
    },
    async adminSignUp(email, password) {
      if (!["fawolepeters@gmail.com", "vectortheviper@gmail.com"].includes(String(email || "").trim().toLowerCase())) throw new Error("This email is not on the approved CUE-RATED team list.");
      if (String(password || "").length < 8) throw new Error("Use a password with at least 8 characters.");
      const { data, error } = await this.sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname + "#admin" } });
      if (error) throw error;
      if (!data.session) throw new Error("Account created. Check your email to confirm the address, then return here and sign in.");
      const { data: role, error: roleError } = await this.sb.rpc("my_role");
      if (roleError) throw roleError;
      if (role !== "admin") throw new Error("Account created, but admin access is not active yet. Confirm your email, then sign in again.");
      S.uid = data.user.id; S.canEdit = true; await this.refresh(); emit();
    },
    async adminSignOut() {
      const { error } = await this.sb.auth.signOut();
      if (error) throw error;
      const { data, error: anonError } = await this.sb.auth.signInAnonymously();
      if (anonError) throw anonError;
      S.uid = data.user.id; S.canEdit = false; S.orders = [];
      await this.refresh(); emit();
    },
    async refresh() {
      const { data, error } = await this.sb.rpc("public_state");
      if (error) { S.error = error.message; emit(); return; }
      S.config = data.config || {};
      S.votes = (data.tally || []).flatMap((r) => Array.from({ length: r.votes }, () => ({ songs: [r.song_id] })));
      S.seatsTaken = Object.fromEntries((data.seats_taken || []).map((s) => [s, true]));
      S.pulse = []; S._meter = data.meter || 0;
      S.voems = data.voems || [];
      const cs = data.cue_stats || {}; S.cueGuesses = cs.guesses || {}; S.cueHype = cs.hype || {};
      const me = await this.sb.rpc("my_state");
      if (!me.error) {
        S.myFan = me.data.fan; S.myVote = me.data.vote; S.myGuesses = me.data.guesses || {}; S.myHype = me.data.hype || {};
        const t = me.data.ticket; S.myTicket = t ? Object.assign({}, t, { amount: Math.round((t.amount_kobo || 0) / 100), heldUntil: t.held_until, claim: t.claim || null }) : null; S.myPayment = null;
      }
      if (S.canEdit) { const o = await this.sb.rpc("list_orders"); if (!o.error) S.orders = (o.data || []).map((x) => Object.assign({}, x, { amount: Math.round((x.amount_kobo || 0) / 100), status: x.status === "pending_payment" ? "awaiting" : x.status })); }
      emit();
    },
    async saveConfig(patch) { const { error } = await this.sb.rpc("save_config", { patch }); if (error) throw error; await this.refresh(); },
    async join(fan) { const { error } = await this.sb.rpc("join_fan", { p: fan }); if (error) throw error; await this.refresh(); },
    async sendAdminTestEmail() {
      const { data, error } = await this.sb.functions.invoke("cue-rated-email", { body: { event: "admin_test" } });
      if (error) throw error;
      if (!data || !data.ok) throw new Error((data && data.error) || "Test email failed.");
      return data;
    },
    async notifyEmail(event, orderCode) {
      try {
        const { error } = await this.sb.functions.invoke("cue-rated-email", { body: { event, order_code: orderCode } });
        if (error) console.warn("CUE-RATED email notification failed:", error.message || error);
      } catch (err) {
        console.warn("CUE-RATED email notification failed:", err);
      }
    },
    async reserve(seatIds, fan) {
      const { data, error } = await this.sb.rpc("reserve_seats", { seat_ids: seatIds, p: fan });
      if (error) throw error;
      await this.refresh();
      if (data && data.code) await this.notifyEmail("booking_received", data.code);
      return { ticket: data, missed: [] };
    },
    async book(sectionId, quantity, fan) {
      const { data, error } = await this.sb.rpc("create_section_order", { section_id: sectionId, quantity, p: fan });
      if (error) throw error;
      await this.refresh();
      if (data && data.code) await this.notifyEmail("booking_received", data.code);
      return { ticket: Object.assign({}, data, { amount: Math.round((data.amount_kobo || 0) / 100) }), missed: [] };
    },
    async claimPaid(claim) {
      const c = claim || {};
      const orderCode = S.myTicket && S.myTicket.code;
      const { error } = await this.sb.rpc("claim_payment", { order_code: orderCode, sender_name: c.name || null, sender_bank: c.bank || null, sender_amount: c.amount || null });
      if (error) throw error;
      await this.refresh();
      if (orderCode) await this.notifyEmail("payment_proof_received", orderCode);
    },
    async decide(o, status) {
      const { error } = await this.sb.rpc(status === "paid" ? "confirm_payment" : "reject_payment", { order_code: o.code });
      if (error) throw error;
      await this.refresh();
      if (status === "paid") await this.notifyEmail("payment_confirmed", o.code);
    },
    async release(o) { const { error } = await this.sb.rpc("reject_payment", { order_code: o.code }); if (error) throw error; await this.refresh(); },
    async guess(n, song) { const { error } = await this.sb.rpc("guess_cue", { cue_n: n, song }); if (error) throw error; await this.refresh(); },
    async hype(n) { const { error } = await this.sb.rpc("hype_cue", { cue_n: n }); if (error) throw error; await this.refresh(); },
    async pay(order, fan) {
      if (!C.paystackPublicKey) throw new Error("Payments are not switched on yet.");
      if (!window.PaystackPop) {
        await new Promise((ok, bad) => { const s = document.createElement("script"); s.src = "https://js.paystack.co/v2/inline.js"; s.onload = ok; s.onerror = () => bad(new Error("Could not load payment.")); document.head.appendChild(s); });
      }
      await new Promise((ok, bad) => {
        new window.PaystackPop().newTransaction({
          key: C.paystackPublicKey, email: fan.email, amount: order.amount_kobo, currency: "NGN", reference: order.code,
          metadata: { seats: order.seats.join(", "), phone: fan.phone },
          onSuccess: () => { setTimeout(() => this.refresh(), 4000); ok(); },
          onCancel: () => bad(new Error("Payment cancelled. Your seats are held for 15 minutes.")),
        });
      });
    },
    async vote(songs) { const { error } = await this.sb.rpc("cast_vote", { song_ids: songs }); if (error) throw error; await this.refresh(); },
    async charge() { const { data, error } = await this.sb.rpc("add_energy"); if (error) throw error; S._meter = data.total; S._mine = data.mine; emit(); },
    async saveVoem(v) { const { error } = await this.sb.rpc("save_voem", { v }); if (error) throw error; await this.refresh(); },
    async deleteVoem(id) { const { error } = await this.sb.rpc("delete_voem", { voem_id: id }); if (error) throw error; await this.refresh(); },
    async listFans() { const { data, error } = await this.sb.rpc("list_fans"); if (error) throw error; return data; },
    async requestCode(phone) { const { error } = await this.sb.auth.updateUser({ phone }); if (error) throw error; },
    async verifyCode(phone, token) { const { error } = await this.sb.auth.verifyOtp({ phone, token, type: "phone_change" }); if (error) throw error; S.verified = true; emit(); },
    async checkIn(code) { const { data, error } = await this.sb.rpc("check_in", { ticket_code: String(code || "").trim().toUpperCase() }); if (error) throw error; return data; },
  };

  // ---------- backend: this browser only ----------
  const local = {
    key: "vector-site-v1",
    read() { try { return JSON.parse(localStorage.getItem(this.key)) || {}; } catch (e) { return {}; } },
    write(d) { try { localStorage.setItem(this.key, JSON.stringify(d)); } catch (e) {} },
    async init() {
      S.uid = "me"; S.canEdit = true;
      this.load();
      return true;
    },
    load() {
      const d = this.read();
      S.config = d.config || {};
      S.myFan = d.fan || null; S.myTicket = d.ticket || null; S.myVote = d.vote || null; S.myPayment = d.payment || null;
      stats([{ uid: "me", g: d.guess || {} }], [{ uid: "me", h: d.hype || {} }], "me");
      S.orders = d.ticket ? [Object.assign({ uid: "me" }, d.ticket, { fan: d.fan || {}, payment: d.payment || null, status: ticketStatus(d.ticket, d.payment) })] : [];
      S.votes = d.vote ? [Object.assign({ uid: "me" }, d.vote)] : [];
      S.seatsTaken = d.payment && d.payment.status === "rejected" ? {} : Object.fromEntries(((d.ticket && d.ticket.seats) || []).map((s) => [s, true]));
      S.pulse = [{ joined: !!d.fan, voted: !!d.vote, ticket: !!d.ticket }];
      S.energy = [{ uid: "me", n: d.energy || 0 }];
      S.voems = (d.voems || []).slice().sort((a, b) => b.n - a.n);
      emit();
    },
    async saveConfig(patch) { const d = this.read(); d.config = Object.assign({}, d.config || {}, patch); this.write(d); this.load(); },
    async join(fan) { const d = this.read(); d.fan = fan; this.write(d); this.load(); },
    async reserve(seatIds, fan) {
      const d = this.read(), st = ticketStatus(d.ticket, d.payment);
      if (st === "paid" || st === "proof_sent") throw new Error("You already have an order in. To add seats, message us on WhatsApp.");
      if (st === "rejected" || st === "expired") { d.ticket = null; d.payment = null; }
      const seats = ((d.ticket && d.ticket.seats) || []).concat(seatIds), hold = Number(merged().payment.holdHours) || 24;
      const ticket = { code: (d.ticket && d.ticket.code) || code(), seats, amount: amountOf(seats), name: fan.name, phone: fan.phone, email: fan.email || "", status: "awaiting", at: now(), heldUntil: new Date(Date.now() + hold * 36e5).toISOString() };
      d.ticket = ticket; d.fan = d.fan || fan; this.write(d); this.load();
      return { ticket, missed: [] };
    },
    async book(secId, qty, fan) { // no shared database: hold nothing, the team assigns seats on WhatsApp
      const d = this.read(), st = ticketStatus(d.ticket, d.payment);
      if (st === "proof_sent") throw new Error("You already have an order in. To change it, message us on WhatsApp.");
      const price = Number(merged().prices[secId]) || 0, sec = (C.sections || []).find((x) => x.id === secId) || {};
      const ticket = { code: (d.ticket && st === "awaiting" && d.ticket.code) || code(), seats: [], section: secId, sectionName: sec.name || secId, qty, amount: price * qty, name: fan.name, phone: fan.phone, email: fan.email || "", status: "awaiting", at: now() };
      d.ticket = ticket; d.payment = null; d.fan = Object.assign({}, d.fan, fan); this.write(d); this.load();
      return { ticket, missed: [] };
    },
    async claimPaid(claim) { const d = this.read(); if (!d.ticket) throw new Error("No order on this device."); d.ticket.status = "proof_sent"; d.ticket.proofAt = now(); d.ticket.claim = Object.assign({}, claim, { at: now() }); this.write(d); this.load(); },
    async decide(o, status) { const d = this.read(); d.payment = { status, at: now(), code: o.code }; this.write(d); this.load(); },
    async release(o) { const d = this.read(); d.payment = { status: "rejected", reason: "expired", at: now() }; this.write(d); this.load(); },
    async guess(n, song) { const d = this.read(); d.guess = Object.assign({}, d.guess, { [n]: song }); this.write(d); this.load(); },
    async hype(n) { const d = this.read(); d.hype = Object.assign({}, d.hype); d.hype[n] = !d.hype[n]; this.write(d); this.load(); },
    async vote(songs) { const d = this.read(); d.vote = { songs, ticket: !!d.ticket, at: now() }; this.write(d); this.load(); },
    async charge() { const d = this.read(); d.energy = (d.energy || 0) + 1; this.write(d); this.load(); },
    async saveVoem(v) { const d = this.read(); const id = v.id || "v" + String(v.n).padStart(3, "0"); d.voems = (d.voems || []).filter((x) => x.id !== id).concat([Object.assign({}, v, { id })]); this.write(d); this.load(); },
    async deleteVoem(id) { const d = this.read(); d.voems = (d.voems || []).filter((x) => x.id !== id); this.write(d); this.load(); },
    async checkIn(code) {
      const d = this.read(); code = String(code || "").trim().toUpperCase();
      if (!d.ticket || d.ticket.code !== code) return { ok: false, reason: "No ticket with that code." };
      if (!d.payment || d.payment.status !== "paid") return { ok: false, reason: "Not paid yet. Confirm the payment in Admin first." };
      d.checkins = d.checkins || {};
      if (d.checkins[code]) return { ok: false, already: true, reason: "Already checked in.", ticket: d.ticket };
      d.checkins[code] = now(); this.write(d); return { ok: true, ticket: d.ticket };
    },
    async listFans() { const d = this.read(); return d.fan ? [Object.assign({ uid: "me", ticket: d.ticket || null }, d.fan)] : []; },
  };

  let backend = null;

  window.VectorStore = {
    S, merged, tally, meter, picksAllowed, cleanPhone,
    meterValue() { return S.mode === "live" ? (S._meter || 0) : meter(); },
    myEnergy() { return S.mode === "live" ? (S._mine || 0) : myEnergy(); },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async init() {
      if (C.supabaseUrl && C.supabaseAnonKey) {
        try {
          if (await live.init()) { backend = live; S.mode = "live"; S.offline = false; emit(); return; }
          throw new Error("Supabase did not initialise.");
        } catch (e) {
          console.error("CUE-RATED production database unavailable", e);
          backend = null; S.mode = "error"; S.offline = true;
          S.error = e && e.message ? e.message : "The booking database is temporarily unavailable.";
          emit(); return;
        }
      }
      try { if (await artifact.init()) { backend = artifact; S.mode = "preview"; emit(); return; } } catch (e) { console.warn("preview backend unavailable", e); }
      await local.init(); backend = local; S.mode = "local";
      S.offline = true;
      emit();
    },
    saveConfig: (p) => backend.saveConfig(p),
    join: (f) => backend.join(f),
    reserve: (ids, f) => backend.reserve(ids, f),
    vote: (songs) => backend.vote(songs),
    listFans: () => backend.listFans(),
    charge: () => backend.charge(),
    saveVoem: (v) => backend.saveVoem(v),
    deleteVoem: (id) => backend.deleteVoem(id),
    checkIn: (code) => backend.checkIn(code),
    claimPaid: (claim) => backend.claimPaid(claim),
    sendAdminTestEmail: () => backend && backend.sendAdminTestEmail ? backend.sendAdminTestEmail() : Promise.reject(new Error("Email testing is available only in live admin mode.")),
    book: (sec, qty, fan) => backend && backend.book ? backend.book(sec, qty, fan) : Promise.reject(new Error("Bookings are paused because the live ticket database is unavailable. Please try again shortly.")),
    decide: (o, status) => backend.decide(o, status),
    release: (o) => backend.release(o),
    guess: (n, song) => backend.guess(n, song),
    hype: (n) => backend.hype(n),
    myStatus: () => ticketStatus(S.myTicket, S.myPayment),
    amountOf,
    adminSignIn: (email, password) => backend.adminSignIn ? backend.adminSignIn(email, password) : Promise.reject(new Error("Team sign-in is available only in live mode.")),
    adminSignUp: (email, password) => backend.adminSignUp ? backend.adminSignUp(email, password) : Promise.reject(new Error("Team account setup is available only in live mode.")),
    adminSignOut: () => backend.adminSignOut ? backend.adminSignOut() : Promise.reject(new Error("Team sign-out is available only in live mode.")),
    requestCode: (phone) => (backend.requestCode ? backend.requestCode(phone) : Promise.resolve()),
    verifyCode: (phone, token) => (backend.verifyCode ? backend.verifyCode(phone, token) : Promise.resolve()),
    needsCode: () => S.mode === "live" && C.requirePhoneCode && !S.verified,
  };
})();
