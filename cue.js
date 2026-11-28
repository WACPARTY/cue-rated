/* CUE-RATED landing page: the "Poster" system (official art direction, Vector_CUE-RATED_POSTER_001).
   Red field, one yellow, black only in Vector's face. Type: Archivo thin condensed for "CUE-", Archivo heavy for "RATED".
   Shapes: solid yellow dots (the cues), a cropped stack of the name, a yellow ticket strip.
   Scroll motion is print-like: hard colour cuts, type that gains weight as it reaches the centre,
   dots that pop in like cue lights, a pinned hero where the stack, face and dot rows move at different speeds,
   and the four editions sliding sideways. One rAF loop drives everything from scroll position; reduced motion turns it off.
   Mounted by app.js on #home. Builds once, then only patches live numbers. */
(function () {
  const C = window.VECTOR_CONFIG, VS = window.VectorStore;
  const A = () => window.VectorApp;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const p2 = (n) => String(n).padStart(2, "0");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const SHOW = Date.parse(C.event.dateISO + "T00:00:00+01:00");
  const BEAT = 19 / 30;
  const placeholder = (s) => /\[[A-Z ]+\]/.test(s || "");
  const ARROW = '<svg class="pr-arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 16 L16 4 M7 4 H16 V13"/></svg>';
  const LOCK = (cls) => '<span class="pr-line ' + (cls || "") + '"><span class="pr-c">CUE-</span><span class="pr-r">RATED</span></span>';
  let clockTimer = 0, noteTimer = 0, audio = null, playing = 0, raf = 0, onScroll = null, onResize = null;

  // ---------- sound: synthesised drum hits, only after a tap ----------
  function ctx() { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === "suspended") audio.resume(); return audio; }
  function hit(kind, when) {
    try {
      const a = ctx(), t = when || a.currentTime, out = a.createGain(); out.connect(a.destination);
      if (kind === 0) {
        const o = a.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
        out.gain.setValueAtTime(0.9, t); out.gain.exponentialRampToValueAtTime(0.001, t + 0.32); o.connect(out); o.start(t); o.stop(t + 0.33); return;
      }
      const len = kind === 2 ? 0.05 : 0.18, buf = a.createBuffer(1, Math.floor(a.sampleRate * len), a.sampleRate), d = buf.getChannelData(0);
      for (let k = 0; k < d.length; k++) d[k] = (Math.random() * 2 - 1) * Math.pow(1 - k / d.length, kind === 3 ? 3 : 2);
      const n = a.createBufferSource(), f = a.createBiquadFilter(); n.buffer = buf;
      f.type = kind === 2 ? "highpass" : "bandpass"; f.frequency.value = kind === 2 ? 7000 : kind === 1 ? 1800 : 1200;
      out.gain.value = kind === 2 ? 0.3 : 0.6; n.connect(f); f.connect(out); n.start(t);
      if (kind === 1) { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = 190; g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12); o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + 0.13); }
    } catch (e) {}
  }

  // ---------- dates for the cues ----------
  const MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
  function revealTime(c) {
    const m = /^(\d+)\s+(\w{3})/.exec(c.reveal || ""); if (!m) return null;
    const mon = MON[m[2]], y = mon >= 10 ? 2026 : 2027;
    return Date.UTC(y, mon, +m[1], 11, 0); // 12:00 Lagos
  }
  function nextCue(cues) {
    const now = Date.now();
    return cues.filter((c) => !c.title).map((c) => ({ c, t: revealTime(c) })).filter((x) => x.t && x.t > now).sort((a, b) => a.t - b.t)[0] || null;
  }
  function inWords(ms) { const d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60; return (d ? d + "d " : "") + h + "h " + (d ? "" : p2(m) + "m"); }
  const ord = (n) => n + (n % 10 === 1 && n !== 11 ? "ST" : n % 10 === 2 && n !== 12 ? "ND" : n % 10 === 3 && n !== 13 ? "RD" : "TH");
  function posterDate(iso) { const d = new Date(iso + "T12:00:00+01:00"); return [d.toLocaleDateString("en-GB", { weekday: "long", timeZone: "Africa/Lagos" }).toUpperCase(), ord(d.getUTCDate()) + " OF " + d.toLocaleDateString("en-GB", { month: "long", timeZone: "Africa/Lagos" }).toUpperCase() + " " + d.getUTCFullYear()]; }
  function shortPrice() {
    const m = VS.merged(), ps = C.sections.map((s) => m.prices[s.id]).filter(Boolean);
    if (!ps.length) return "";
    const lo = Math.min.apply(null, ps), all = ps.every((p) => p === lo);
    return (all ? "" : "FROM ") + (lo % 1000 === 0 ? lo / 1000 + "K" : A().fmt(lo)) + " NAIRA";
  }

  // ---------- markup ----------
  function tilesHTML() {
    const a = A(), m = VS.merged();
    return C.sections.map((s, i) => {
      const left = a.seatsLeft(s), price = m.prices[s.id];
      return '<a class="cl-tile" href="#tickets" data-sec-go="' + s.id + '"><span class="pr-tn">' + p2(i + 1) + '</span><span class="pr-tname">' + esc(s.name) + "</span>" +
        '<span class="pr-tmeta"><b>' + left + "</b> left</span>" + ARROW + "</a>";
    }).join("");
  }
  function cueRows(cues) {
    const nx = nextCue(cues), last = cues[cues.length - 1], rows = [];
    if (nx) rows.push('<li><span class="pr-k">Next drop</span><b>Cue ' + p2(nx.c.n) + " · " + esc(nx.c.reveal) + '</b><span data-nextin>in ' + inWords(nx.t - Date.now()) + "</span></li>");
    const revealed = cues.filter((c) => c.title);
    if (revealed.length) { const r = revealed[revealed.length - 1]; rows.push('<li><span class="pr-k">Latest</span><b>' + esc(r.title) + "</b><span>Cue " + p2(r.n) + "</span></li>"); }
    if (last && !last.title) rows.push('<li><span class="pr-k">Cue 14</span><b>On the night</b><span>The closer stays secret</span></li>');
    return rows.join("");
  }
  // ---------- the 14 cues: states, progress, the cue card ----------
  function cueState(c) {
    if (c.title) return "on";
    if (c.reveal === "On the night") return "night";
    const t = revealTime(c); return t && t <= Date.now() ? "due" : "locked";
  }
  function cueClass(c, nx) { const st = cueState(c); return (st === "on" ? "on" : st === "due" ? "due" : st === "night" ? "night" : "") + (nx && nx.c.n === c.n ? " next" : ""); }
  function progHTML(cues) {
    const n = cues.filter((c) => c.title).length;
    return '<span class="pr-prog-n"><b>' + p2(n) + "</b>/14 revealed</span><span class=\"pr-prog-bar\">" + cues.map((c) => "<i" + (c.title ? ' class="on"' : "") + "></i>").join("") + "</span>";
  }
  function songList() {
    const seen = new Set(), out = [];
    const add = (t, ft) => { const k = String(t || "").trim(); if (!k || seen.has(k.toLowerCase())) return; seen.add(k.toLowerCase()); out.push({ t: k, ft: ft || "" }); };
    (C.eras || []).forEach((e) => (e.songs || []).forEach((s) => add(s.t, s.ft)));
    (VS.merged().extraSongs || []).forEach((s) => add(s.t, s.ft));
    return out;
  }
  const search = (q) => encodeURIComponent("Vector " + q);
  function listenLinks(c) {
    const L = (C.music && C.music.links) || {}, q = c.title + (c.ft ? " " + c.ft : "");
    const items = [];
    if (c.link) items.push(["Play", c.link, "main"]);
    items.push(["Spotify", "https://open.spotify.com/search/" + search(q)], ["Apple Music", "https://music.apple.com/ng/search?term=" + search(q)], ["YouTube", "https://www.youtube.com/results?search_query=" + search(q)], ["Audiomack", "https://audiomack.com/search?q=" + search(q)]);
    return items.map(([l, h, k]) => '<a class="cs-ln' + (k ? " main" : "") + '" href="' + esc(h) + '" target="_blank" rel="noopener">' + l + " " + ARROW + "</a>").join("");
  }
  let sheetN = 0;
  function sheetHTML(n) {
    const m = VS.merged(), cues = m.cues || C.cues, c = cues.find((x) => x.n === n), st = cueState(c), cur = (m.curator && m.curator.name) || C.series.editions[0].curator || "The curator";
    const prev = cues.find((x) => x.n === n - 1), next = cues.find((x) => x.n === n + 1);
    const t = revealTime(c), left = t ? t - Date.now() : 0;
    const chip = st === "on" ? "Revealed" : st === "night" ? "Saved for the night" : st === "due" ? "Dropping any moment" : "Drops " + c.reveal;
    let body = "";
    if (st === "on") {
      const hyped = !!(VS.S.myHype || {})[n], count = (VS.S.cueHype || {})[n] || 0;
      body = '<h3 class="cs-title" id="cs-h">' + esc(c.title) + "</h3>" + (c.ft ? '<p class="cs-ft">ft. ' + esc(c.ft) + "</p>" : "") +
        (c.note ? '<blockquote class="cs-note">“' + esc(c.note) + "”<cite>" + esc(cur) + ", on why it’s cue " + p2(n) + "</cite></blockquote>" : "") +
        '<div class="cs-listen">' + listenLinks(c) + "</div>" +
        '<div class="cs-row"><button class="cs-hype" type="button" data-hype="' + n + '" aria-pressed="' + hyped + '"><span>' + (hyped ? "Hyped" : "Hype this cue") + "</span><b>" + A().fmt(count) + "</b></button>" +
        '<button class="cs-share" type="button" data-share="' + n + '">Share</button></div>';
    } else {
      const mine = (VS.S.myGuesses || {})[n], g = (VS.S.cueGuesses || {})[n] || {}, total = Object.values(g).reduce((a, b) => a + b, 0);
      const top = Object.entries(g).sort((a, b) => b[1] - a[1]).slice(0, 5);
      const when = st === "night" ? "Vector closes the night with it. Only " + esc(cur) + " knows." : st === "due" ? "It drops any moment now." : "Drops in <b>" + inWords(left) + "</b> · " + esc(c.reveal) + ", 12 noon";
      body = '<h3 class="cs-title locked" id="cs-h">' + (st === "night" ? "The closer" : "Locked") + '</h3><p class="cs-when">' + when + "</p>" +
        '<div class="cs-guess"><h4>Guess cue ' + p2(n) + "</h4>" +
        (mine ? '<p class="cs-mine">Your guess: <b>' + esc(mine) + "</b> <span>Tap another song to change it.</span></p>" : '<p class="cs-mine">Which Vector track is ' + esc(cur) + " putting here?</p>") +
        '<input class="cs-find" data-cs-find placeholder="Search Vector’s songs" autocomplete="off" aria-label="Search songs">' +
        '<div class="cs-songs" data-cs-songs>' + songList().map((s) => '<button type="button" class="cs-song' + (mine === s.t ? " on" : "") + '" data-guess="' + esc(s.t) + '">' + esc(s.t) + (s.ft ? "<small>ft. " + esc(s.ft) + "</small>" : "") + "</button>").join("") +
        '<button type="button" class="cs-song other" data-guess-other>Something else…</button></div>' +
        (VS.S.offline ? "" : '<div class="cs-crowd"><h4>The crowd thinks' + (total ? " <span>" + total + " guess" + (total === 1 ? "" : "es") + "</span>" : "") + "</h4>" +
        (top.length ? top.map(([song, k]) => '<div class="cs-bar' + (song === mine ? " me" : "") + '"><span>' + esc(song) + "</span><b>" + Math.round((100 * k) / total) + '%</b><i style="width:' + Math.max(4, Math.round((100 * k) / total)) + '%"></i></div>').join("") : '<p class="cs-none">No guesses yet. Be the first.</p>') + "</div>") + "</div>" +
        (st === "locked" ? '<button class="cs-remind" type="button" data-remind="' + n + '">Remind me when it drops ' + ARROW + "</button>" : "");
    }
    return '<header class="cs-top"><span class="cs-n"><i>CUE</i>' + p2(n) + '</span><span class="cs-chip ' + st + '">' + esc(chip) + '</span><button class="cs-x" type="button" data-cs-close aria-label="Close">×</button></header>' +
      '<div class="cs-body">' + body + "</div>" +
      '<nav class="cs-nav">' + (prev ? '<button type="button" data-cs-go="' + prev.n + '">← Cue ' + p2(prev.n) + "</button>" : "<span></span>") + (next ? '<button type="button" data-cs-go="' + next.n + '">Cue ' + p2(next.n) + " →</button>" : "<span></span>") + "</nav>";
  }
  let lastFocus = null;
  function openCue(root, n, focusPanel) {
    const sh = root.querySelector("[data-sheet]"), panel = sh.querySelector("[data-cs-panel]");
    sheetN = n; panel.innerHTML = sheetHTML(n); panel.scrollTop = 0;
    if (sh.hidden) { lastFocus = document.activeElement; sh.hidden = false; document.documentElement.classList.add("cs-lock"); requestAnimationFrame(() => sh.classList.add("open")); }
    if (focusPanel !== false) panel.focus({ preventScroll: true });
  }
  function closeCue(root) {
    const sh = root.querySelector("[data-sheet]"); if (!sh || sh.hidden) return;
    sh.classList.remove("open"); document.documentElement.classList.remove("cs-lock"); sheetN = 0;
    setTimeout(() => { sh.hidden = true; }, reduce ? 0 : 260);
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }
  function reminder(c) {
    const t = revealTime(c); if (!t) return;
    const d = new Date(t), stamp = (x) => x.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
    const txt = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CUE-RATED//EN", "BEGIN:VEVENT", "UID:cue-" + c.n + "@cue-rated", "DTSTAMP:" + stamp(new Date()), "DTSTART:" + stamp(d), "DURATION:PT15M",
      "SUMMARY:CUE-RATED: cue " + p2(c.n) + " drops", "DESCRIPTION:" + location.href.split("#")[0] + "#cue-" + c.n, "BEGIN:VALARM", "TRIGGER:-PT0M", "ACTION:DISPLAY", "DESCRIPTION:Cue " + p2(c.n) + " just dropped", "END:VALARM", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "text/calendar" })); a.download = "cue-rated-cue-" + p2(c.n) + ".ics";
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function build() {
    const m = VS.merged(), e = m.event, ed = C.series.editions, cur = ed[0].curator || "a fan";
    const cues = m.cues || C.cues, nx = nextCue(cues), [day, dlong] = posterDate(e.dateISO);
    const know = (C.know || []).map((k) => ({ q: k.q, a: k.q === "Doors" ? e.doors : k.a })).filter((k) => !placeholder(k.a));
    const time = /soon/i.test(e.doors) ? "TIME SOON" : String(e.doors).toUpperCase();
    const price = shortPrice(), venueUp = (e.venue + ", " + e.city + " NG").toUpperCase();
    const head = '<picture class="pr-head"><source type="image/webp" srcset="img/vector-head-sm.webp 480w, img/vector-head.webp 800w" sizes="(min-width: 900px) 34vh, 62vw"><img src="img/vector-head.webp" alt="Vector, head on, lit from above" width="800" height="992" fetchpriority="high" decoding="async"></picture>';
    const contact = (C.contact && C.contact.tickets) || "";
    return '<div class="pr">' +
      // HERO: the poster, pinned while its layers move apart
      '<section class="cl-hero pr-hero" data-hero aria-label="CUE-RATED, Edition 01">' +
        '<h1 class="sr">CUE-RATED by You, Edition 01. Vector, curated by ' + esc(cur) + ". " + esc(e.dateLabel) + ", " + esc(time) + ", " + esc(e.venue) + ", " + esc(e.city) + ".</h1>" +
        '<div class="pr-pin">' +
          '<div class="pr-stack" aria-hidden="true">' + LOCK("ghost") + '<div class="pr-mid"><a class="pr-venue" href="#cl-know" aria-label="' + esc(e.venue) + '"></a><span class="pr-vector">VECTOR</span></div>' + LOCK("main") + "</div>" +
          '<div class="pr-stage"><div class="pr-face"><div class="pr-dots r1" aria-hidden="true"><i></i><i></i><i></i><i></i></div>' + head + '</div><div class="pr-dots r2" aria-hidden="true"><i></i><i></i><i></i><i></i><i class="pr-smile"></i></div></div>' +
          '<div class="pr-info"><span><b>' + esc(day) + "</b> " + esc(dlong) + "</span><span>" + esc(time) + "</span><span>" + esc(venueUp) + "</span></div>" +
          '<a class="pr-strip" href="#tickets" data-herocta><span><b>TICKETS</b> ON SALE</span><span class="pr-strip-go">GET TICKETS ' + ARROW + "</span></a>" +
        "</div></section>" +

      // COUNTDOWN: hard cut to yellow
      '<section class="pr-yel pr-count" aria-label="Countdown to Edition 01"><p class="pr-kicker"><span>Edition 01</span><span>Curated by ' + esc(cur) + '</span></p><div class="pr-clock" data-cpclock role="timer"></div></section>' +

      // CONCEPT: lines gain weight as they cross the middle of the screen
      '<section class="pr-sec pr-concept" aria-labelledby="pr-how-h"><h2 class="sr" id="pr-how-h">How CUE-RATED works</h2>' +
        '<p class="pr-morph" data-morph>ONE FAN.</p><p class="pr-morph" data-morph>14 CUES.</p><p class="pr-morph" data-morph>ONE NIGHT.</p><p class="pr-morph y" data-morph>RATED BY YOU.</p>' +
        '<ol class="pr-steps"><li><b>01</b><span>Every edition, one fan is picked to curate the night.</span></li><li><b>02</b><span>They cue 14 tracks from across Vector’s catalogue, in their order.</span></li><li><b>03</b><span>Vector performs the whole set live, with the room.</span></li></ol></section>' +

      // THE SET: the poster dots are the 14 cues
      '<section class="pr-sec pr-set" id="cl-set" data-set aria-labelledby="cl-set-h"><h2 class="pr-title" id="cl-set-h"><span class="t">' + esc(cur.toUpperCase()) + '’S</span> <span class="b">14 CUES</span></h2>' +
        '<div class="pr-curator"><p>' + esc((m.curator && m.curator.line) || "") + '</p><div class="pr-prog" data-prog>' + progHTML(cues) + "</div></div>" +
        '<div class="pr-cues" role="group" aria-label="The 14 cues of Edition 01" data-cuegrid>' +
        cues.map((c, i) => '<button class="pr-cue cl-cue ' + cueClass(c, nx) + '" style="--i:' + i + '" data-pad="' + i + '" aria-haspopup="dialog" aria-label="Cue ' + c.n + ": " + esc(c.title || (c.reveal === "On the night" ? "saved for the night" : "drops " + c.reveal)) + '"><span>' + p2(c.n) + "</span></button>").join("") +
        '<button class="pr-play" data-play aria-pressed="false" aria-label="Play the bank: a short beat through the cues"><svg viewBox="0 0 22 22"><path class="pl" d="M6 3 L19 11 L6 19Z"/><path class="ps" d="M5 3 H9 V19 H5Z M13 3 H17 V19 H13Z"/></svg></button>' +
        '</div><p class="pr-note" data-padnote aria-live="polite">Tap a cue to open it. Guess the locked ones before they drop.</p>' +
        '<ul class="pr-rows" data-cuerows>' + cueRows(cues) + "</ul></section>" +

      // TICKETS: the yellow strip, opened up
      '<section class="pr-yel pr-tix" id="cp-tix" data-tix aria-labelledby="cl-tix-h"><h2 class="pr-huge" id="cl-tix-h">TICKETS</h2>' +
        '<p class="pr-price">On sale now<span><b data-cpleft>' + A().fmt(A().seatsLeftTotal()) + "</b> seats left</span></p>" +
        '<div class="pr-tiles" data-cpsecs>' + tilesHTML() + "</div>" +
        '<div class="pr-status"><span><i class="pr-live"></i>On sale</span><span>Show in <b data-cpmini></b></span><span>Up to ' + (C.maxSeatsPerOrder || 6) + " per order · QR entry</span></div>" +
        '<a class="pr-btn" href="#tickets">PICK YOUR SEAT ' + ARROW + "</a></section>" +

      // EDITIONS: four panels slide sideways while you scroll down
      '<section class="pr-eds" data-eds aria-labelledby="pr-ed-h"><div class="pr-eds-pin"><h2 class="pr-title" id="pr-ed-h"><span class="t">FOUR EDITIONS</span> <span class="b">A&nbsp;YEAR</span></h2><div class="pr-track">' +
        ed.map((x, i) => '<article class="pr-ed' + (x.n === 1 ? " now" : "") + '"><span class="pr-ed-n">' + p2(x.n) + '</span><div><b>' + esc(x.label.toUpperCase()) + "</b><span>" + (x.curator ? "Curated by " + esc(x.curator) : "Curated by you? Ballot soon") + "</span><em>" + esc(x.status) + "</em></div></article>").join("") +
        "</div></div></section>" +

      knowHTML(e, know, price, contact) +

      // FOOTER: the stack again, cropped at the bottom
      '<footer class="pr-foot"><div class="pr-foot-row"><i class="pr-smile big" aria-hidden="true"></i><div>' +
        '<a class="pr-btn portal" href="#site" data-portal>ENTER THE FULL VECTOR SITE ' + ARROW + "</a>" +
        (contact ? '<p class="pr-contact">CONTACT <a href="tel:' + esc(contact.replace(/\s/g, "")) + '">' + esc(contact) + "</a></p>" : "") +
        '<p class="pr-small"><a href="#join">Join the Pit</a> for drops first · <a href="#terms">Ticket terms</a> · <a href="#privacy">Privacy</a> · Art direction: WACPEOPLE</p></div></div>' +
        '<div class="pr-stack end" aria-hidden="true">' + LOCK("main") + LOCK("ghost") + "</div></footer>" +

      '<div class="cs" data-sheet hidden><div class="cs-back" data-cs-close></div><div class="cs-panel" role="dialog" aria-modal="true" aria-labelledby="cs-h" tabindex="-1" data-cs-panel></div></div>' +
      '<a class="pr-bar" href="#tickets" data-bar><span><b>TICKETS</b> ON SALE · <b data-cpleft2>' + A().fmt(A().seatsLeftTotal()) + "</b> left</span><span>GET TICKETS " + ARROW + "</span></a>" +
    "</div>";
  }

  // ---------- know before you go: every answer comes with the thing you'd do next ----------
  function knowHTML(e, know, price, contact) {
    const tel = (contact || "").replace(/[^\d+]/g, ""), wa = tel.replace(/^\+/, "");
    const maps = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(e.mapsQuery || e.venue + ", " + e.city);
    const [day, dlong] = posterDate(e.dateISO);
    const extra = know.filter((k) => !/^(Doors|Venue|Your ticket|Tickets)$/i.test(k.q));
    const btn = (href, label, attrs) => '<a class="pr-kbtn" href="' + href + '"' + (attrs || "") + ">" + label + " " + ARROW + "</a>";
    return '<section class="pr-sec pr-know" id="cl-know" aria-labelledby="pr-know-h"><h2 class="pr-title" id="pr-know-h"><span class="t">KNOW BEFORE</span> <span class="b">YOU&nbsp;GO</span></h2><div class="pr-kgrid">' +
      '<article class="pr-kc when"><span class="pr-kl">When</span><b class="pr-kv">' + esc(day.slice(0, 3)) + " 1 JAN 2027</b><p>Doors open <b>" + esc(e.doors) + "</b>. The set starts after.</p>" +
        '<div class="pr-kacts"><button class="pr-kbtn" type="button" data-ics>Add to calendar ' + ARROW + "</button></div></article>" +
      '<article class="pr-kc where"><span class="pr-kl">Where</span><b class="pr-kv">' + esc(e.venue.toUpperCase()) + "</b><p>" + esc(e.address ? e.address + ", Lagos" : e.city).replace(/Lagos Island, Lagos$/, "Lagos Island") + ".</p>" +
        '<div class="pr-kacts">' + btn(maps, "Directions", ' target="_blank" rel="noopener"') + "</div></article>" +
      '<article class="pr-kc tix"><span class="pr-kl">Tickets</span><b class="pr-kv">On sale</b><p>Pick your seat, see the price, pay by transfer. Up to ' + (C.maxSeatsPerOrder || 6) + " seats per order. Your QR code comes by email and lives on this site. One scan per ticket at the door.</p>" +
        '<div class="pr-kacts">' + btn("#tickets", "Get tickets") + btn("#ticket", "My ticket") + "</div></article>" +
      (tel ? '<article class="pr-kc help"><span class="pr-kl">Questions</span><b class="pr-kv pr-tel">' + esc(contact) + "</b><p>Tickets, seats or getting in. Call or WhatsApp the team.</p>" +
        '<div class="pr-kacts">' + btn("tel:" + tel, "Call") + btn("https://wa.me/" + wa, "WhatsApp", ' target="_blank" rel="noopener"') + "</div></article>" : "") +
      "</div>" +
      (extra.length ? '<dl class="pr-kmore">' + extra.map((k) => "<div><dt>" + esc(k.q) + "</dt><dd>" + esc(k.a) + "</dd></div>").join("") + "</dl>" : "") +
      "</section>";
  }
  function ics(e) {
    const d = e.dateISO.replace(/-/g, ""), m = /(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i.exec(e.doors || "");
    let h = m ? (+m[1] % 12) + (/pm/i.test(m[3]) ? 12 : 0) : 18; const mi = m && m[2] ? m[2] : "00";
    const txt = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CUE-RATED//EN", "BEGIN:VEVENT", "UID:cue-rated-ed01@vector", "DTSTAMP:" + new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z",
      "DTSTART;TZID=Africa/Lagos:" + d + "T" + String(h).padStart(2, "0") + mi + "00", "DURATION:PT5H",
      "SUMMARY:Vector: CUE-RATED Edition 01", "LOCATION:" + e.venue + ", " + (e.address || "") + ", " + e.city,
      "DESCRIPTION:Doors " + e.doors + ". Bring your QR ticket.", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "text/calendar" })); a.download = "cue-rated-edition-01.ics";
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ---------- live pieces ----------
  function clock() {
    const el = document.querySelector("[data-cpclock]"); if (!el) return;
    const ms = Math.max(0, SHOW - Date.now()), u = [Math.floor(ms / 864e5), Math.floor(ms / 36e5) % 24, Math.floor(ms / 6e4) % 60, Math.floor(ms / 1e3) % 60];
    const names = ["DAYS", "HRS", "MIN", "SEC"];
    if (!el.firstChild) el.innerHTML = u.map((v, i) => '<div><b class="pr-digits" data-u="' + i + '"></b><span>' + names[i] + "</span></div>").join("");
    u.forEach((v, i) => {
      const box = el.querySelector('[data-u="' + i + '"]'), txt = p2(v);
      if (box.dataset.v === txt) return; box.dataset.v = txt;
      box.innerHTML = txt.split("").map((d) => '<span class="odo"><span' + (reduce ? "" : ' class="roll"') + ">" + d + "</span></span>").join("");
    });
    const mini = document.querySelector("[data-cpmini]"); if (mini) mini.textContent = p2(u[0]) + "D " + p2(u[1]) + ":" + p2(u[2]);
  }
  function patch() {
    const a = A(); if (!a) return;
    document.querySelectorAll("[data-cpleft],[data-cpleft2]").forEach((b) => (b.textContent = a.fmt(a.seatsLeftTotal())));
    const s = document.querySelector("[data-cpsecs]"); if (s) s.innerHTML = tilesHTML();
    const cues = VS.merged().cues || C.cues, nx = nextCue(cues);
    document.querySelectorAll("[data-cuegrid] [data-pad]").forEach((b) => { const c = cues[+b.dataset.pad]; b.className = "pr-cue cl-cue " + cueClass(c, nx); });
    const pg = document.querySelector("[data-prog]"); if (pg) pg.innerHTML = progHTML(cues);
    const panel = document.querySelector("[data-cs-panel]");
    if (panel && sheetN && !(document.activeElement && document.activeElement.matches("[data-cs-find]"))) { const y = panel.scrollTop; panel.innerHTML = sheetHTML(sheetN); panel.scrollTop = y; }
  }
  function flashPad(root, i) { const pad = root.querySelector('[data-pad="' + i + '"]'); if (!pad) return; pad.classList.remove("hit"); void pad.offsetWidth; pad.classList.add("hit"); }

  const PATTERN = [[0, 2], [2], [2], [0, 2], [1, 2], [2], [0, 2], [2], [0, 2], [2], [0, 2], [2], [1, 3], [2], [2], [2]];
  const LANE = { 0: [0, 4, 8, 12], 1: [1, 5, 9, 13], 2: [2, 6, 10], 3: [3, 7, 11] };
  function playBank(root, btn) {
    if (playing) { stopBank(btn); return; }
    const a = ctx(), step = BEAT / 4, t0 = a.currentTime + 0.06; let n = 0;
    btn.classList.add("on"); btn.setAttribute("aria-pressed", "true");
    const tick = () => {
      PATTERN[n % 16].forEach((k) => {
        const when = t0 + n * step; hit(k, when);
        const L = LANE[k], i = L[Math.floor(n / 4) % L.length];
        setTimeout(() => flashPad(root, i), Math.max(0, (when - a.currentTime) * 1000));
      });
      n++;
      if (n >= 64) { stopBank(btn); return; }
      playing = setTimeout(tick, Math.max(0, (t0 + n * step - a.currentTime - 0.03) * 1000));
    };
    playing = setTimeout(tick, 0);
  }
  function stopBank(btn) { clearTimeout(playing); playing = 0; if (btn) { btn.classList.remove("on"); btn.setAttribute("aria-pressed", "false"); } }

  // ---------- fit: every stack line spans its box, like the poster ----------
  function fit(root) {
    root.querySelectorAll(".pr-stack").forEach((st) => {
      const par = st.parentElement, cs = getComputedStyle(par), box = par.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); if (!box) return;
      const lines = st.querySelectorAll(".pr-line");
      lines.forEach((l) => (l.style.fontSize = "100px"));
      const w = lines[0].scrollWidth || 1;
      let fs = (100 * box) / w;
      const isHero = !!st.closest(".pr-hero");
      if (isHero && innerWidth >= 900) fs = Math.min(fs, innerHeight * 0.2); // landscape: keep room for the face
      lines.forEach((l) => (l.style.fontSize = fs.toFixed(2) + "px"));
      st.style.setProperty("--fs", fs.toFixed(2) + "px");
      if (isHero) {
        // tall phones: repeat the name above, like the poster's cropped stack, instead of leaving a gap under the face
        st.querySelectorAll(".pr-line.extra").forEach((x) => x.remove());
        const stage = st.parentElement.querySelector(".pr-stage"), face = stage.querySelector(".pr-face");
        const d = parseFloat(getComputedStyle(stage).getPropertyValue("--d")) || 50;
        const headH = Math.min(face.clientHeight * 1.07, innerWidth * 0.74);
        const free = stage.clientHeight - (headH * 0.93 + d + 14 + 28), lh = fs * 0.8;
        const n = Math.max(0, Math.min(3, Math.floor(free / lh)));
        const ghost = st.querySelector(".pr-line.ghost");
        for (let k = 0; k < n; k++) { const x = ghost.cloneNode(true); x.classList.remove("ghost"); x.classList.add("extra"); ghost.after(x); }
      }
    });
    root.querySelectorAll(".pr-huge").forEach((h) => { const par = h.parentElement, cs = getComputedStyle(par), box = par.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); h.style.fontSize = "100px"; h.style.fontSize = Math.min((100 * box) / h.scrollWidth, 370).toFixed(1) + "px"; });
    // morph lines: size them so the heaviest, widest state still fits
    const ms = root.querySelectorAll("[data-morph]"); if (!ms.length) return;
    const box = ms[0].parentElement.clientWidth - 2 * parseFloat(getComputedStyle(ms[0]).paddingLeft || 0);
    let widest = 0;
    ms.forEach((l) => { l.style.fontSize = "100px"; l.style.fontVariationSettings = "'wght' 900, 'wdth' 100"; widest = Math.max(widest, l.scrollWidth); });
    const fs = Math.min((100 * box) / widest, innerHeight * 0.27);
    ms.forEach((l) => (l.style.fontSize = fs.toFixed(1) + "px"));
  }

  // ---------- scroll engine: one loop, every value from scroll position ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (t) => t * t * (3 - 2 * t);
  function scene(root) {
    const vh = innerHeight;
    const hero = root.querySelector("[data-hero]");
    if (hero) {
      const r = hero.getBoundingClientRect(), p = clamp(-r.top / Math.max(1, r.height - vh), 0, 1);
      hero.style.setProperty("--p", p.toFixed(4));
    }
    root.querySelectorAll("[data-morph]").forEach((l) => {
      const r = l.getBoundingClientRect(), c = r.top + r.height / 2;
      const t = ease(clamp(1 - Math.abs(c - vh * 0.5) / (vh * 0.3), 0, 1));
      l.style.fontVariationSettings = "'wght' " + Math.round(150 + 750 * t) + ", 'wdth' " + (62 + 38 * t).toFixed(1);
      l.style.setProperty("--t", t.toFixed(3));
    });
    const set = root.querySelector("[data-set]");
    if (set) {
      const r = set.getBoundingClientRect(), p = clamp((vh * 0.92 - r.top) / (vh * 0.75), 0, 1);
      set.style.setProperty("--p", p.toFixed(4));
    }
    const eds = root.querySelector("[data-eds]");
    if (eds) {
      const r = eds.getBoundingClientRect(), p = clamp(-r.top / Math.max(1, r.height - vh), 0, 1);
      const tr = eds.querySelector(".pr-track"), over = Math.max(0, tr.scrollWidth - tr.parentElement.clientWidth);
      tr.style.transform = "translate3d(" + (-over * ease(p)).toFixed(1) + "px,0,0)";
    }
  }
  function startEngine(root) {
    cancelAnimationFrame(raf);
    if (onScroll) removeEventListener("scroll", onScroll);
    if (onResize) removeEventListener("resize", onResize);
    if (reduce) { root.classList.add("still"); fit(root); return; }
    let queued = false;
    onScroll = () => { if (queued) return; queued = true; raf = requestAnimationFrame(() => { queued = false; if (!document.body.contains(root)) return; scene(root); }); };
    onResize = () => { fit(root); onScroll(); };
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", onResize);
    fit(root); scene(root);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { fit(root); scene(root); });
  }

  function wireUp(root) {
    root.addEventListener("click", (ev) => {
      const pad = ev.target.closest("[data-pad]");
      if (pad) {
        const i = +pad.dataset.pad, c = (VS.merged().cues || C.cues)[i];
        hit(i % 4); flashPad(root, i);
        root.querySelector("[data-padnote]").textContent = "Cue " + p2(c.n) + ": " + (c.title ? c.title : c.reveal === "On the night" ? "saved for the night." : "drops " + c.reveal + ".");
        openCue(root, c.n);
        return;
      }
      if (ev.target.closest("[data-cs-close]")) { closeCue(root); return; }
      const go2 = ev.target.closest("[data-cs-go]"); if (go2) { const n = +go2.dataset.csGo; hit(n % 4); flashPad(root, n - 1); openCue(root, n); return; }
      const gs = ev.target.closest("[data-guess]");
      if (gs) { gs.classList.add("on"); hit(1); VS.guess(sheetN, gs.dataset.guess).catch((er) => alertIn(root, er)); return; }
      if (ev.target.closest("[data-guess-other]")) {
        const f = root.querySelector("[data-cs-find]"), v = f && f.value.trim();
        if (v) { hit(1); VS.guess(sheetN, v.slice(0, 60)).catch((er) => alertIn(root, er)); } else if (f) { f.focus(); f.placeholder = "Type the song, then tap Something else"; }
        return;
      }
      const hy = ev.target.closest("[data-hype]"); if (hy) { hit(0); VS.hype(+hy.dataset.hype).catch((er) => alertIn(root, er)); return; }
      const rm = ev.target.closest("[data-remind]"); if (rm) { reminder((VS.merged().cues || C.cues).find((x) => x.n === +rm.dataset.remind)); return; }
      const sh = ev.target.closest("[data-share]");
      if (sh) {
        const c = (VS.merged().cues || C.cues).find((x) => x.n === +sh.dataset.share), url = location.href.split("#")[0] + "#cue-" + c.n, text = "Cue " + p2(c.n) + " of CUE-RATED: " + c.title + ". Vector, 1 January, J. Randle Centre.";
        if (navigator.share) navigator.share({ title: "CUE-RATED", text, url }).catch(() => {});
        else navigator.clipboard.writeText(text + " " + url).then(() => { sh.textContent = "Link copied"; }, () => {});
        return;
      }
      const pl = ev.target.closest("[data-play]"); if (pl) { playBank(root, pl); return; }
      if (ev.target.closest("[data-ics]")) { ics(VS.merged().event); return; }
      const g = ev.target.closest("[data-sec-go]"); if (g) sessionStorage.setItem("cp-sec", g.dataset.secGo);
      const v = ev.target.closest('a[href="#cl-know"]'); if (v) { ev.preventDefault(); const k = document.getElementById("cl-know"); if (k) k.scrollIntoView({ behavior: reduce ? "auto" : "smooth" }); }
      const portal = ev.target.closest("[data-portal]");
      if (portal && !reduce) { ev.preventDefault(); root.classList.add("go-out"); setTimeout(() => { location.hash = "#site"; }, 420); }
    });
    const bar = root.querySelector("[data-bar]"), seen = { hero: true, tix: false };
    const sync = () => bar.classList.toggle("show", !seen.hero && !seen.tix);
    new IntersectionObserver(([en]) => { seen.hero = en.isIntersecting; sync(); }).observe(root.querySelector("[data-herocta]"));
    new IntersectionObserver(([en]) => { seen.tix = en.isIntersecting; sync(); }, { threshold: 0.12 }).observe(root.querySelector("[data-tix]"));
    clearInterval(noteTimer);
    noteTimer = setInterval(() => { const r = root.querySelector("[data-cuerows]"); if (!r || !document.body.contains(r)) return clearInterval(noteTimer); r.innerHTML = cueRows(VS.merged().cues || C.cues); }, 60000);
    root.addEventListener("input", (ev) => {
      const f = ev.target.closest("[data-cs-find]"); if (!f) return;
      const q = f.value.trim().toLowerCase();
      root.querySelectorAll("[data-cs-songs] [data-guess]").forEach((b) => { b.hidden = q && !b.textContent.toLowerCase().includes(q); });
    });
    root.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") closeCue(root);
      if (ev.key === "Enter" && ev.target.matches("[data-cs-find]")) { const v = ev.target.value.trim(); if (v) VS.guess(sheetN, v.slice(0, 60)).catch((er) => alertIn(root, er)); }
    });
    startEngine(root);
    const dl = /^#cue-(\d{1,2})$/.exec(location.hash);
    if (dl && +dl[1] >= 1 && +dl[1] <= 14) setTimeout(() => { const s = document.getElementById("cl-set"); if (s) s.scrollIntoView(); openCue(root, +dl[1]); }, 300);
  }
  function alertIn(root, er) { const p = root.querySelector("[data-cs-panel] .cs-body"); if (p) p.insertAdjacentHTML("afterbegin", '<p class="cs-err" role="alert">' + esc((er && er.message) || "Couldn’t save. Try again.") + "</p>"); }

  window.CueLanding = {
    mount(app) {
      if (app.dataset.cue === "1") { patch(); return; }
      app.dataset.cue = "1";
      stopBank();
      app.innerHTML = build();
      document.title = "CUE-RATED: Edition 01. Vector, 1 January 2027, J. Randle Centre, Lagos.";
      wireUp(app.firstElementChild);
      clearInterval(clockTimer); clock(); clockTimer = setInterval(() => { if (app.dataset.cue === "1") clock(); else clearInterval(clockTimer); }, 1000);
    },
  };
})();
