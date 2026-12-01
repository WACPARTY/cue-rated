/* Vector, Live Wire front end. Static, no build step. Data layer: store.js. */
(function () {
  const C = window.VECTOR_CONFIG;
  const VS = window.VectorStore;
  const S = VS.S;
  const app = document.getElementById("app");
  const root = document.documentElement;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString("en-NG");
  const naira = (n) => "₦" + fmt(n);
  const p2 = (n) => String(n).padStart(2, "0");
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  const SHOW = Date.parse(C.event.dateISO + "T00:00:00+01:00");

  let view = "home", voemNo = null, menuOpen = false, flash = null, fans = null, picks = null;
  let selected = new Set(), activeSec = C.sections[1] ? C.sections[1].id : C.sections[0].id;
  let prevRanks = {}, bumped = new Set(), toast = "", lastCharge = 0, dropRun = 0, codeSent = false, door = null;
  let pending = false;
  // Form drafts live outside the DOM so a render cannot erase in-progress input.
  const formDrafts = Object.create(null);

  // ---------- routing ----------
  const PAGES = ["home", "site", "listen", "voems", "vote", "tickets", "ticket", "door", "eras", "join", "about", "privacy", "terms", "backstage", "admin"];
  function route() {
    const h = (location.hash || "").replace("#", "");
    const m = h.match(/^voem-(\d+)$/);
    if (m) { view = "voem"; voemNo = Number(m[1]); return; }
    view = PAGES.includes(h) ? h : "home";
  }
  const LINKS = [["home", "CUE-RATED", "Edition 01, 1 January"], ["tickets", "Tickets", "Secure your seat"], ["ticket", "My ticket", "Your QR"], ["site", "Vector", "The full site"], ["join", "Join the Pit", "WhatsApp first"]];
  const MORE = [["listen", "Listen", "Every song, every app"], ["voems", "Voems", "Bars, every Friday"], ["eras", "Eras", "2010 to now"], ["about", "About", "Bio and booking"]];
  const NOBAR = ["tickets", "ticket", "door", "backstage", "vote", "eras", "admin"];

  // ---------- catalogue ----------
  function catalogue() {
    const m = VS.merged();
    const eras = C.eras.map((e) => Object.assign({}, e));
    if (m.extraSongs.length) eras.push({ id: "added", year: "New", title: "Added by Vector's team", note: "", color: "#F4F4F0", songs: m.extraSongs });
    return eras;
  }
  function songIndex() { const idx = {}; catalogue().forEach((e) => e.songs.forEach((s) => { idx[s.id] = Object.assign({ era: e.title }, s); })); return idx; }
  const ft = (s) => (s && s.ft ? '<span class="ft">ft. ' + esc(s.ft) + "</span>" : "");

  // ---------- streaming ----------
  const PLATFORMS = [["spotify", "Spotify"], ["apple", "Apple Music"], ["audiomack", "Audiomack"], ["boomplay", "Boomplay"], ["youtube", "YouTube"], ["soundcloud", "SoundCloud"], ["deezer", "Deezer"]];
  function searchUrl(p, q) {
    const e = encodeURIComponent(q);
    return { spotify: "https://open.spotify.com/search/" + e, apple: "https://music.apple.com/search?term=" + e, audiomack: "https://audiomack.com/search?q=" + e, boomplay: "https://www.boomplay.com/search/default/" + e, youtube: "https://www.youtube.com/results?search_query=" + e, soundcloud: "https://soundcloud.com/search?q=" + e, deezer: "https://www.deezer.com/search/" + e }[p];
  }
  const artistUrl = (p) => C.music.links[p] || searchUrl(p, "Vector Tha Viper");
  const pref = () => store.get("vector-platform") || "spotify";

  // ---------- shell ----------
  function strip() {
    if (S.mode === "preview") return '<div class="strip">Team preview. Payments are off: seats are reserved, not sold.</div>';
    if (S.mode === "local" && !S.offline) return '<div class="strip">Offline preview. Saved in this browser only.</div>';
    if (S.stale) return '<div class="strip">Can’t reach live data yet. Numbers may be behind.</div>';
    return "";
  }
  function ticker() {
    const top = topSongs(1)[0];
    const rv = reveals().find((r) => r.value);
    const items = ["CUE-RATED", daysLeft() + " days to " + VS.merged().event.title, fmt(seatsLeftTotal()) + " seats left", VS.meterValue() ? "Hype " + fmt(VS.meterValue()) : "Hold the button. Make noise", "Curated by " + (C.series.editions[0].curator || "a fan"), rv ? rv.label + ": " + rv.value : "Next drop soon"];
    const run = items.map((t) => "<span>" + esc(t) + "</span>").join("");
    return '<div class="ticker" aria-hidden="true"><div class="ticker-run" style="animation-delay:-' + ((Date.now() / 1000) % 28).toFixed(2) + 's">' + run + run + "</div></div>";
  }
  function top() {
    return '<header class="top"><a class="mark" href="#home" aria-label="Vector, home">VECTOR</a><nav class="topnav" aria-label="Main">' +
      LINKS.slice(1, 4).map(([id, label]) => '<a href="#' + id + '" class="' + (view === id ? "on" : "") + '">' + label + "</a>").join("") +
      '</nav><div class="row" style="flex-wrap:nowrap"><a class="btn hot top-cta" href="#tickets">Tickets</a><button class="menu-btn" data-act="menu" aria-expanded="' + menuOpen + '" aria-controls="menu">Menu</button></div></header>';
  }
  function menu() {
    const team = S.canEdit ? [["backstage", "Backstage", "Vector’s team"], ["door", "Door", "Check tickets in"]] : [];
    const item = (big) => ([id, label, note], i) => '<a href="#' + id + '" class="' + (big ? "" : "lite ") + (view === id ? "on" : "") + '"><span class="dot">' + p2(i + 1) + '</span><span class="wide">' + label + '</span><span class="small">' + note + "</span></a>";
    return '<div class="menu" id="menu" role="dialog" aria-label="Menu" ' + (menuOpen ? "" : "hidden") + '><div class="menu-head"><span class="mark">VECTOR</span><button class="menu-btn" data-act="menu">Close</button></div><nav>' +
      LINKS.map(item(true)).join("") + '</nav><p class="menu-label">More Vector</p><nav>' + MORE.concat(team).map(item(false)).join("") +
      '</nav><div class="menu-foot">' + esc(VS.merged().event.experience) + ". " + esc(C.event.rally) + "</div></div>";
  }
  function foot() {
    const c = C.contact;
    return '<footer><span class="wide" style="font-size:22px">' + esc(C.event.rally) + '</span><nav>' + LINKS.concat(MORE).map(([id, l]) => '<a href="#' + id + '">' + l + "</a>").join("") + '<a href="#privacy">Privacy</a><a href="#terms">Ticket terms</a></nav>' +
      '<p class="small mute">' + (c.booking ? 'Booking: <a href="mailto:' + esc(c.booking) + '">' + esc(c.booking) + "</a>. " : "") + "Built with WACPeople.</p></footer>";
  }
  function note() { if (!flash) return ""; const f = flash; flash = null; return '<div class="flash ' + (f.bad ? "bad" : "") + '" role="status">' + esc(f.text) + "</div>"; }

  // ---------- live pieces ----------
  function daysLeft() { return Math.max(0, Math.floor((SHOW - Date.now()) / 864e5)); }
  function clockParts() {
    let d = Math.max(0, SHOW - Date.now());
    const days = Math.floor(d / 864e5); d -= days * 864e5;
    const h = Math.floor(d / 36e5); d -= h * 36e5;
    const m = Math.floor(d / 6e4); d -= m * 6e4;
    return [p2(days), p2(h), p2(m), p2(Math.floor(d / 1e3))];
  }
  function clock() {
    const v = clockParts();
    return '<div class="clock" aria-label="Time until the show">' + ["days", "hours", "minutes", "seconds"].map((u, i) => '<div><b data-clock="' + i + '">' + v[i] + "</b><span>" + u + "</span></div>").join("") + "</div>";
  }
  function topSongs(n) {
    const t = VS.tally(), idx = songIndex();
    return Object.entries(t).filter(([id]) => idx[id]).sort((a, b) => b[1] - a[1]).slice(0, n).map(([id, v]) => ({ id, v, s: idx[id] }));
  }
  function wall(n) {
    const rows = topSongs(n);
    if (!rows.length) return '<p class="soft" style="padding-top:12px">No picks yet. The first pick sets the tone.</p>';
    const now = {};
    const html = '<ol class="wall">' + rows.map((r, i) => {
      now[r.id] = i;
      const was = prevRanks[r.id];
      const diff = was === undefined ? 0 : was - i;
      if (diff > 0) bumped.add(r.id);
      const mv = diff > 0 ? '<span class="mv up">up ' + diff + "</span>" : diff < 0 ? '<span class="mv">down ' + -diff + "</span>" : '<span class="mv">steady</span>';
      return '<li class="' + (diff > 0 ? "bump" : "") + '"><span class="rk">' + p2(i + 1) + '</span><span><span class="t">' + esc(r.s.t) + "</span>" + ft(r.s) + '</span><span class="n"><b>' + fmt(r.v) + "</b>" + mv + "</span></li>";
    }).join("") + "</ol>";
    prevRanks = now;
    return html;
  }
  function milestones() {
    const ms = VS.merged().milestones.slice().sort((a, b) => a.at - b.at);
    const n = VS.meterValue();
    const next = ms.find((m) => n < m.at) || null;
    return { ms, n, next };
  }
  function energyBlock() {
    const { ms, n, next } = milestones();
    return '<section class="section" aria-labelledby="en-h"><div class="section-head"><h2 id="en-h">Hype meter</h2><span class="live"><i></i>live</span></div>' +
      (n ? '<div class="energy-num" aria-live="polite">' + fmt(n) + "</div>" : '<div class="energy-num first" aria-live="polite">Be the first noise</div>') +
      '<div class="vu" aria-hidden="true">' + Array.from({ length: 24 }, (_, i) => '<i style="height:' + (18 + i * 3.2) + 'px"></i>').join("") + "</div>" +
      '<button class="hold" data-hold aria-label="Hold to make noise"><span>Hold am. Make noise.</span></button>' +
      '<p class="small soft" aria-live="polite" data-toast style="margin-top:8px">' + esc(toast || (VS.myEnergy() ? "Your noise so far: " + fmt(VS.myEnergy()) : "Press and hold until it fills. Every charge unlocks the next drop.")) + "</p>" +
      '<ul class="ladder">' + ms.map((m) => '<li class="' + (n >= m.at ? "hit" : next === m ? "next" : "") + '"><span class="dot">' + fmt(m.at) + "</span><span>" + esc(m.label) + "</span><span class=\"small\">" + (n >= m.at ? "unlocked" : next === m ? fmt(m.at - n) + " to go" : "") + "</span></li>").join("") + "</ul></section>";
  }
  function stage() {
    const photo = (C.photos || [])[0];
    const media = C.heroVideo ? '<video src="' + esc(C.heroVideo) + '" autoplay muted loop playsinline aria-hidden="true"></video>' : photo ? '<img src="' + esc(photo.src) + '" alt="' + esc(photo.alt) + '">' : "";
    const e = VS.merged().event;
    return '<div class="stage">' + media + '<div class="cam"><span class="live"><i></i>LIVE</span><span class="dot">CAM 01</span></div>' +
      '<p class="exp dot">Vector Live <span class="gold">' + esc(e.experience || C.event.experience) + '</span></p>' +
      '<h1 class="led-wall"><span class="sr">' + esc(e.title) + '. </span><span class="fit" data-fit aria-hidden="true">CUE-RATED</span><span class="fit hotline" data-fit>' + esc(e.experience || C.event.experience) + '</span></h1>' +
      '<div class="stage-when"><b>' + esc(e.dateLabel) + '</b><span>' + esc(e.venue) + ", " + esc(e.city) + '</span></div>' + clock() +
      '<div class="row stage-cta"><a class="btn hot" href="#tickets">Secure your seat</a><a class="btn led" href="#home">CUE-RATED</a></div></div>';
  }

  // ---------- views ----------
  function reveals() { const m = VS.merged(); return (m.reveals || C.reveals || []); }
  function sticker(t, cls) { return '<span class="sticker ' + (cls || "") + '" style="--r:' + ((t.length * 7) % 12 - 6) + 'deg">' + esc(t) + "</span>"; }
  function home() {
    const m = VS.merged(), latest = S.voems[0], L = C.music.latest, rv = reveals();
    const crew = location.href.split("#")[0].split("?")[0] + "?crew=" + encodeURIComponent((S.myFan && S.myFan.phone ? S.myFan.phone.slice(-4) : "pit")) + "#home";
    const crewMsg = "I'm pulling up to " + m.event.title + ", " + m.event.dateLabel + ". Who you dey come with? " + crew;
    const bars = latest ? '<a class="bars-strip" href="#voem-' + latest.n + '"><span class="small mute">Bars of the week</span><span class="wide">' + latest.lines.filter(Boolean).slice(0, 2).map(esc).join("<br>") + '</span><span class="sticker mini">Voem ' + p2(latest.n) + "</span></a>" : "";
    return stage() + bars +
      '<section class="section" aria-labelledby="seat-h"><div class="section-head"><h2 id="seat-h">Secure your seat</h2><span class="live"><i></i>' + fmt(seatsLeftTotal()) + ' left</span></div>' +
      '<div class="sec-list">' + C.sections.map((s) => { const left = seatsLeft(s), all = secSeats(s).length; return '<a class="sec-row" href="#tickets" data-sec-go="' + s.id + '"><span class="wide">' + esc(s.name) + '</span><span class="small soft">' + priceOf(s.id) + '</span><span class="bar"><i style="width:' + Math.round(100 * (all - left) / Math.max(1, all)) + '%"></i></span><span class="dot">' + left + "</span></a>"; }).join("") + "</div>" +
      '<p class="small soft" style="margin-top:10px">' + (seatsLeftTotal() < 120 ? "Seats dey go. No dull." : "One fan cued the set. You come sing every word.") + "</p></section>" +
      '<section class="section" aria-labelledby="drop-h"><div class="section-head"><h2 id="drop-h">The drops</h2><span class="small mute">on the countdown</span></div><ol class="drops">' +
      rv.map((r, i) => '<li class="' + (r.value ? "out" : "") + '"><span class="dot">' + p2(i + 1) + '</span><span><span class="small mute">' + esc(r.label) + '</span><span class="wide">' + (r.value ? esc(r.value) : "Locked") + '</span></span><span class="small">' + (r.value ? sticker("Out!", "mini") : esc(r.when)) + "</span></li>").join("") + "</ol></section>" +
      '<div class="two">' + energyBlock() +
      '<section class="section" aria-labelledby="wall-h"><div class="section-head"><h2 id="wall-h">The set</h2><span class="small mute">14 tracks</span></div><p class="wide crew-q" style="font-size:clamp(26px,7vw,44px)">Curated by ' + esc(C.series.editions[0].curator) + '</p><p class="soft">A fan picked 14 tracks. Vector performs every one with you on 1 January.</p>' +
      '<a class="btn led" href="#home" style="width:100%;margin-top:12px">See the set</a></section></div>' +
      '<section class="section" aria-labelledby="crew-h"><div class="section-head"><h2 id="crew-h">Pull up with your crew</h2></div><p class="wide crew-q">Who you dey come with?</p>' +
      '<div class="row"><a class="btn hot" href="https://wa.me/?text=' + encodeURIComponent(crewMsg) + '" target="_blank" rel="noopener">Send to the group chat</a><button class="btn" data-act="copy-crew" data-link="' + esc(crew) + '">Copy my link</button></div></section>' +
      '<section class="section" aria-labelledby="know-h"><div class="section-head"><h2 id="know-h">Know before you go</h2></div><dl class="know">' +
      (C.know || []).map((k) => "<div><dt>" + esc(k.q) + "</dt><dd>" + esc(k.q === "Doors" ? m.event.doors : k.a) + "</dd></div>").join("") + '</dl><p class="small"><a href="#terms">Ticket terms</a></p></section>' +
      '<section class="section more" aria-labelledby="more-h"><div class="section-head"><h2 id="more-h">More Vector</h2><span class="small mute">while you wait</span></div><div class="more-grid">' +
      '<a href="#listen"><span class="small mute">Out now</span><span class="wide">' + esc(L.title) + '</span><span class="small soft">Listen</span></a>' +
      '<a href="' + (latest ? "#voem-" + latest.n : "#voems") + '"><span class="small mute">Fridays</span><span class="wide">' + (latest ? "Voem " + p2(latest.n) : "Voems") + '</span><span class="small soft">Just bars</span></a>' +
      '<a href="#eras"><span class="small mute">2010 to now</span><span class="wide">Eras</span><span class="small soft">Every chapter</span></a></div></section>';
  }

  function listen() {
    const L = C.music.latest, p = pref();
    const embeds = (C.music.spotifyArtistId ? '<iframe class="embed" style="height:352px" title="Vector on Spotify" src="https://open.spotify.com/embed/artist/' + esc(C.music.spotifyArtistId) + '" loading="lazy" allow="autoplay; clipboard-write; encrypted-media; fullscreen"></iframe>' : "") +
      (C.music.youtubeVideoId ? '<iframe class="embed" style="aspect-ratio:16/9" title="Vector on YouTube" src="https://www.youtube-nocookie.com/embed/' + esc(C.music.youtubeVideoId) + '" loading="lazy" allowfullscreen></iframe>' : "") +
      (C.audioClip ? '<audio controls preload="none" src="' + esc(C.audioClip) + '" style="width:100%"></audio>' : "");
    return '<header class="page-head"><h1>Listen</h1><p class="soft">Pick your app once. Every song on this site then opens there.</p></header>' +
      '<div class="wrap"><div class="np"><span class="small mute">Out now</span><span class="wide">' + esc(L.title) + "</span>" + (L.ft ? '<span class="soft">ft. ' + esc(L.ft) + "</span>" : "") + '<p class="soft" style="margin:0">' + esc(L.note) + "</p>" + embeds + "</div>" +
      '<h2 class="wide" style="font-size:20px;margin:24px 0 10px">Your app</h2><div class="platforms">' + PLATFORMS.map(([id, name]) => '<a href="' + esc(artistUrl(id)) + '" target="_blank" rel="noopener" data-pref="' + id + '" class="' + (p === id ? "pref" : "") + '"><span>' + name + "</span><span class=\"small\">" + (p === id ? "yours" : "") + "</span></a>").join("") + "</div></div>" +
      '<section class="section"><div class="section-head"><h2>Every era</h2><span class="small mute">opens in ' + esc(PLATFORMS.find((x) => x[0] === p)[1]) + "</span></div>" +
      catalogue().filter((e) => e.songs.length).map((e) => '<p class="small mute" style="margin:14px 0 0"><span class="dot hot">' + esc(e.year) + "</span> " + esc(e.title) + '</p><ol class="wall tracks">' + e.songs.map((s) => '<li><span><span class="t">' + esc(s.t) + "</span>" + ft(s) + '</span><a class="btn" style="min-height:44px" href="' + esc(searchUrl(p, "Vector " + s.t)) + '" target="_blank" rel="noopener" aria-label="Play ' + esc(s.t) + '">Play</a></li>').join("") + "</ol>").join("") + "</section>";
  }

  function voems() {
    return '<header class="page-head"><h1>Voems</h1><p class="soft">Visual poems. Every week Vector drops a few lines of bars, nothing else.</p></header>' +
      (S.voems.length ? '<div class="wrap"><ul class="archive">' + S.voems.map((v) => '<li><a href="#voem-' + v.n + '"><span class="dot">VOEM ' + p2(v.n) + '</span><span><span class="wide">' + esc(v.lines[0] || "") + '</span><br><span class="small mute">' + esc(v.date || "") + "</span></span></a></li>").join("") + "</ul></div>"
        : '<div class="wrap"><p class="soft">The first voem drops soon. <a href="#join">Join the Pit</a> and it comes straight to your WhatsApp.</p></div>');
  }
  function voem() {
    const v = S.voems.find((x) => x.n === voemNo);
    if (!v) return '<div class="page-head"><p class="soft">That voem isn’t out yet. <a href="#voems">See every voem</a>.</p></div>';
    const i = S.voems.indexOf(v), newer = S.voems[i - 1], older = S.voems[i + 1];
    const lines = v.lines.filter(Boolean);
    const share = "https://wa.me/?text=" + encodeURIComponent("Voem " + v.n + " by Vector:\n\n" + lines.join("\n") + "\n\n" + location.href);
    return '<article class="voem" data-run="' + dropRun + '"><div class="voem-head"><span class="dot">VOEM ' + p2(v.n) + '</span><span class="small mute">' + esc(v.date || "") + '</span></div><div class="bars" aria-live="polite">' +
      lines.map((l, k) => { const size = l.length < 12 ? "clamp(44px,13vw,110px)" : l.length < 20 ? "clamp(34px,9.5vw,84px)" : "clamp(26px,7vw,64px)"; return '<span style="font-size:' + size + ";animation-delay:" + (k * 0.7).toFixed(1) + 's">' + esc(l) + "</span>"; }).join("") +
      "</div></article>" + '<div class="voem-actions"><button class="btn hot" data-act="replay">Replay the drop</button>' + (v.audio ? '<button class="btn" data-act="play" data-src="' + esc(v.audio) + '">Play voice note</button>' : "") +
      '<button class="btn" data-act="saveimg" data-n="' + v.n + '">Save as image</button><a class="btn" href="' + esc(share) + '" target="_blank" rel="noopener">Share on WhatsApp</a></div>' +
      '<div class="wrap row" style="justify-content:space-between">' + (older ? '<a href="#voem-' + older.n + '">Voem ' + older.n + "</a>" : "<span></span>") + (newer ? '<a href="#voem-' + newer.n + '">Voem ' + newer.n + "</a>" : "") + "</div>";
  }

  function codeStep() {
    return '<div class="wrap"><form class="form" data-form="code"><p class="soft">We sent a 6-digit code to ' + esc(S.myFan ? S.myFan.phone : "your number") + '. Enter it to verify your number.</p><label>Code<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></label><div class="row"><button class="btn hot" type="submit">Verify</button><button class="btn" type="button" data-act="resend">Send a new code</button></div></form></div>';
  }
  function vote() {
    if (VS.merged().vote.open === false) return '<header class="page-head"><h1>The set is curated</h1><p class="soft">At CUE-RATED by You, one fan curates each edition’s 14 tracks. Edition 01 is curated by ' + esc(C.series.editions[0].curator) + '.</p></header><div class="wrap row"><a class="btn hot" href="#home">See the set</a><a class="btn" href="#tickets">Secure your seat</a></div>';
    const m = VS.merged(), allowed = VS.picksAllowed(), open = m.vote.open !== false;
    if (picks === null) picks = new Set((S.myVote && S.myVote.songs) || []);
    let gate;
    if (!open) gate = '<div class="gate">Voting is closed. Here’s what the Pit picked.</div>';
    else if (!S.myFan) gate = '<div class="gate"><span>Join the Pit to pick a song. Ticket holders pick ' + m.vote.ticketPicks + '.</span><a class="btn hot" href="#join">Join the Pit</a></div>';
    else if (VS.needsCode()) return '<header class="page-head"><h1>Set the set</h1></header>' + note() + codeStep();
    else gate = '<div class="gate"><span>You can pick ' + allowed + " song" + (allowed > 1 ? "s" : "") + (S.myTicket ? " as a ticket holder." : ".") + "</span>" + (S.myTicket ? "" : '<a class="btn" href="#tickets">Get a ticket for ' + m.vote.ticketPicks + "</a>") + "</div>";
    const list = catalogue().filter((e) => e.songs.length).map((e) => '<fieldset class="era-group"><legend><span class="dot">' + esc(e.year) + "</span>" + esc(e.title) + "</legend>" +
      e.songs.map((s) => { const on = picks.has(s.id), dis = !S.myFan || !open || (!on && picks.size >= allowed);
        return '<label class="pick ' + (on ? "on" : "") + '"><input type="checkbox" data-pick="' + esc(s.id) + '" ' + (on ? "checked" : "") + (dis ? " disabled" : "") + '><span><span class="t">' + esc(s.t) + "</span>" + ft(s) + "</span></label>"; }).join("") + "</fieldset>").join("");
    return '<header class="page-head"><h1>Set the set</h1><p class="soft">Na una go set the set. The most-picked songs go into the show on ' + esc(m.event.dateLabel) + ". " + esc(m.vote.closesLabel) + ".</p></header>" + note() + gate +
      '<div class="vote-grid"><form data-form="vote">' + list + (S.myFan && open ? '<div class="sticky"><span><b>' + picks.size + "</b> of " + allowed + ' picked</span><button class="btn ink" type="submit"' + (picks.size ? "" : " disabled") + ">" + (S.myVote ? "Update my picks" : "Lock in my picks") + "</button></div>" : "") + "</form>" +
      '<aside aria-labelledby="w2"><div class="section-head"><h2 id="w2">Song wall</h2><span class="live"><i></i>live</span></div>' + wall(12) + "</aside></div>";
  }

  function secSeats(sec) { const out = []; sec.rows.forEach((r) => { for (let i = 1; i <= sec.seats; i++) out.push(sec.id + "-" + r + "-" + i); }); return out; }
  function seatsLeft(sec) { return secSeats(sec).filter((id) => !S.seatsTaken[id]).length; }
  function seatsLeftTotal() { return C.sections.reduce((a, s) => a + seatsLeft(s), 0); }
  function priceOf(id) { const p = VS.merged().prices[id]; return p ? naira(p) : "Price soon"; }
  function fanForm(kind, cta) {
    const f = S.myFan || {}, needEmail = kind === "reserve" && S.mode === "live";
    return '<form class="form" data-form="' + kind + '"><label>Name<input name="name" required autocomplete="name" value="' + esc(f.name) + '"></label>' +
      '<label>WhatsApp number<input name="phone" required inputmode="tel" autocomplete="tel" placeholder="+234 801 234 5678" value="' + esc(f.phone) + '"></label>' +
      '<label>Email' + (needEmail ? " (your ticket is sent here)" : " (optional)") + '<input name="email" type="email" autocomplete="email" ' + (needEmail ? "required " : "") + 'value="' + esc(f.email) + '"></label>' +
      '<label>City<input name="city" autocomplete="address-level2" value="' + esc(f.city || "Lagos") + '"></label>' +
      '<label class="check"><input type="checkbox" name="consent" required ' + (f.consent ? "checked" : "") + '><span>Send me Vector news, voems and ticket drops on WhatsApp, SMS and email. I can leave any time. See the <a href="#privacy">privacy policy</a>.</span></label>' +
      '<button class="btn ' + (kind === "reserve" ? "ink" : "hot") + '" type="submit">' + esc(cta) + "</button></form>";
  }
  function tablesContactCard() {
    const contact = helpLine();
    const digits = contact.tel.replace(/[^0-9]/g, "");
    if (!digits) return "";
    const message = "Hi Vector team, I'm interested in a Tables ticket for CUE-RATED Edition 01.";
    return '<section class="wrap cart" aria-label="Tables tickets" style="margin-top:18px"><div class="section-head"><h2>Tables</h2><span class="small mute">By enquiry</span></div><p class="soft">For table reservations, contact the team directly.</p><div class="row table-contact-actions"><a class="btn" href="https://wa.me/' + digits + '?text=' + encodeURIComponent(message) + '" target="_blank" rel="noopener noreferrer">WhatsApp us</a><a class="btn" href="tel:' + esc(contact.tel) + '">Call us</a></div></section>';
  }
  function generalSections() { return C.sections.filter((s) => String(s.name || "").toLowerCase() !== "tables"); }

  let bookSec = null, bookQty = 1;
  function bookPage() { // public site before the database is connected: pick a section and a quantity; the team assigns seats
    const e = VS.merged().event, t = S.myTicket, prices = VS.merged().prices, max = C.maxSeatsPerOrder || 6;
    const areas = generalSections();
    bookSec = areas.some((s) => s.id === bookSec) ? bookSec : (areas[0] || C.sections[0]).id;
    const price = Number(prices[bookSec]) || 0, total = price * bookQty;
    return '<header class="page-head"><h1>Secure your seat</h1><p class="soft">' + esc(e.dateLabel) + ", " + esc(e.doors) + ". " + esc(e.venue) + ", " + esc(e.city) + ". Pick your section and how many. We confirm your transfer and send your seat numbers on WhatsApp.</p></header>" +
      (t ? '<div class="my-ticket"><div><div class="small mute">Your order</div><div class="dot">' + esc(t.code) + '</div><div class="small">' + esc(seatText(t)) + ", " + esc(STATUS_WORD[VS.myStatus()] || "") + '</div></div><a class="btn hot" href="#ticket">' + (VS.myStatus() === "awaiting" ? "Finish paying" : "See status") + "</a></div>" : "") + note() + tablesContactCard() +
      '<div class="wrap"><h2 class="pay-h"><span>1</span> General Access — ' + naira(price) + '</h2><p class="small mute">Choose your preferred area</p><div class="book-secs">' + areas.map((x) => '<button type="button" class="book-sec' + (x.id === bookSec ? " on" : "") + '" data-act="book-sec" data-sec="' + x.id + '" aria-pressed="' + (x.id === bookSec) + '"><b>' + esc(x.name) + "</b><span>" + priceOf(x.id) + "</span></button>").join("") + "</div>" +
      '<h2 class="pay-h"><span>2</span> How many</h2><div class="book-qty"><button type="button" data-act="book-qty" data-d="-1" aria-label="One less"' + (bookQty <= 1 ? " disabled" : "") + '>−</button><b aria-live="polite">' + bookQty + '</b><button type="button" data-act="book-qty" data-d="1" aria-label="One more"' + (bookQty >= max ? " disabled" : "") + '>+</button><span>' + (total ? naira(total) : "") + "</span></div>" +
      '<h2 class="pay-h"><span>3</span> Your details</h2><div class="cart" style="margin:0">' + fanForm("book", "Continue to payment") + '<p class="small" style="margin-top:10px">Next: transfer ' + (total ? naira(total) : "the total") + ' and send your screenshot on WhatsApp. Up to ' + max + ' per order. <a href="#terms">Ticket terms</a>.</p></div></div>';
  }
  function seatText(t) { return t.section ? t.qty + " × " + (t.sectionName || t.section) + (t.seats && t.seats.length ? " (" + t.seats.join(", ") + ")" : ", seats assigned on confirmation") : (t.seats || []).join(", "); }
  function tickets() {
    if (S.mode === "error") return '<header class="page-head"><h1>Bookings temporarily paused</h1><p class="soft">We cannot reach the live ticket database right now. No order has been placed. Please try again shortly or contact the CUE-RATED team.</p><p class="small">' + esc(S.error || "Database connection unavailable") + '</p></header>' + tablesContactCard();
    if (S.offline) return bookPage();
    const e = VS.merged().event, t = S.myTicket, areas = generalSections();
    const sec = areas.find((s) => s.id === activeSec) || areas[0] || C.sections[0];
    activeSec = sec.id;
    const sel = Array.from(selected), total = sel.reduce((a, id) => a + (Number(VS.merged().prices[id.split("-")[0]]) || 0), 0);
    const rows = sec.rows.map((r) => '<div class="seat-row" style="--n:' + sec.seats + '"><span class="dot">' + esc(r) + "</span>" + Array.from({ length: sec.seats }, (_, i) => {
      const id = sec.id + "-" + r + "-" + (i + 1), mine = t && (t.seats || []).includes(id), cls = mine ? "mine" : S.seatsTaken[id] ? "taken" : selected.has(id) ? "sel" : "";
      return '<button class="seat ' + cls + '" ' + (cls === "taken" || cls === "mine" ? "disabled " : 'data-seat="' + id + '" ') + 'aria-pressed="' + (cls === "sel") + '" aria-label="' + esc(sec.name + ", row " + r + ", seat " + (i + 1) + (cls === "taken" ? ", taken" : cls === "mine" ? ", yours" : "")) + '"></button>';
    }).join("") + "</div>").join("");
    return '<header class="page-head"><h1>Secure your seat</h1><p class="soft">' + esc(e.dateLabel) + ". " + esc(e.venue) + ", " + esc(e.city) + ". " + esc(e.doors) + ". Edition 01 of CUE-RATED by You: a 14-track set curated by " + esc(C.series.editions[0].curator) + ", performed live by Vector.</p></header>" +
      (t ? '<div class="my-ticket"><div><div class="small mute">Your ticket</div><div class="dot">' + esc(t.code) + '</div><div class="small">' + esc(t.section ? (t.qty + " × " + (t.sectionName || t.section)) : (t.seats || []).join(", ")) + ", " + esc(STATUS_WORD[VS.myStatus()] || "") + '</div></div><a class="btn hot" href="#ticket">' + (VS.myStatus() === "paid" ? "Show my ticket" : VS.myStatus() === "awaiting" ? "Finish paying" : "See status") + "</a></div>" : "") +
      note() + tablesContactCard() + '<div class="pay-h wrap"><span>1</span> General Access — ₦20,000</div><p class="wrap small mute">Choose your preferred area</p><div class="stage-bar">STAGE</div><div class="sections">' + areas.map((s) => '<button class="sec ' + (s.id === sec.id ? "on" : "") + '" data-sec="' + s.id + '" aria-pressed="' + (s.id === sec.id) + '"><span><span class="wide">' + esc(s.name) + '</span><br><span class="small">' + priceOf(s.id) + '</span></span><span style="text-align:right"><span class="dot">' + seatsLeft(s) + '</span><br><span class="small">left</span></span></button>').join("") + "</div>" +
      '<div class="seat-rows" aria-label="' + esc(sec.name) + ' seats">' + rows + '</div><div class="keys"><span><i></i>Open</span><span><i class="k-sel"></i>Your pick</span><span><i class="k-taken"></i>Taken</span>' + (t ? '<span><i class="k-mine"></i>Yours</span>' : "") + "</div>" +
      '<p class="wrap small mute" style="margin-top:10px">Sample layout until the venue plan is final. Up to ' + C.maxSeatsPerOrder + " seats per order.</p>" +
      (sel.length ? '<div class="cart"><p style="font-weight:800;font-size:18px">' + sel.length + " seat" + (sel.length > 1 ? "s" : "") + ": " + esc(sel.join(", ")) + (total ? ", " + naira(total) : "") + "</p>" + fanForm("reserve", "Reserve and pay by transfer") + '<p class="small" style="margin-top:10px">Next: transfer ' + (total ? naira(total) : "the total") + ', then send your screenshot on WhatsApp. Your QR ticket unlocks once we confirm. <a href="#terms">Ticket terms</a>.</p></div>' : "");
  }
  const STATUS_WORD = { awaiting: "waiting for your transfer", proof_sent: "proof sent, we're checking", paid: "confirmed", rejected: "not confirmed", expired: "hold ran out" };
  function waLink(t, text) {
    const pay = VS.merged().payment, to = String((t && t.to) || pay.whatsapp || "").replace(/\D/g, "");
    const msg = text || ("Hi CUE-RATED team. I've paid " + naira(t.amount || VS.amountOf(t.seats)) + " for Edition 01.\nTicket: " + t.code + "\n" + (t.section ? "Tickets: " + t.qty + " × " + (t.sectionName || t.section) : "Seats: " + (t.seats || []).join(", ")) + "\nPhone: " + (t.phone || "") + "\nName: " + (t.name || (S.myFan && S.myFan.name) || "") + "\nMy transfer screenshot is attached.");
    return "https://wa.me/" + to + "?text=" + encodeURIComponent(msg);
  }
  function payBox(t) {
    const pay = VS.merged().payment, missing = (v) => !v || /^\[.*\]$/.test(v), amt = t.amount || VS.amountOf(t.seats);
    const row = (label, val, copy) => '<div class="pay-row"><span class="pay-l">' + label + '</span><b class="pay-v">' + esc(val) + "</b>" + (copy ? '<button class="pay-copy" type="button" data-act="copy-val" data-val="' + esc(copy) + '" aria-label="Copy ' + label + '">Copy</button>' : "") + "</div>";
    return '<div class="pay-card">' + row("Amount", naira(amt), String(amt)) + row("Bank", pay.bank) + row("Account name", pay.accountName) + row("Account number", pay.accountNumber, missing(pay.accountNumber) ? "" : pay.accountNumber) +
      row("Reference", t.code, t.code) + '<p class="pay-tip">Put <b>' + esc(t.code) + "</b> in the transfer description so we can match it fast.</p>" +
      (missing(pay.accountNumber) ? '<p class="pay-tip bad">Account details are not set yet. The team adds them in Admin.</p>' : "") + "</div>";
  }
  function steps(at) {
    const names = ["Seats held", "Transfer", "Tell us", "Confirmed"];
    return '<ol class="pay-steps">' + names.map((n, i) => '<li class="' + (i < at ? "done" : i === at ? "now" : "") + '"><span>' + (i < at ? "✓" : i + 1) + "</span>" + n + "</li>").join("") + "</ol>";
  }
  function ticketPage() {
    const t = S.myTicket, st = VS.myStatus(), e = VS.merged().event, pay = VS.merged().payment;
    if (!t) return '<header class="page-head"><h1>My ticket</h1><p class="soft">No ticket on this device yet. <a href="#tickets">Get one</a>.</p></header>';
    const seats = esc(seatText(t)), amt = t.amount || VS.amountOf(t.seats), help = helpLine();
    if (st === "paid") {
      setTimeout(drawQR, 0);
      return '<header class="page-head"><h1>My ticket</h1></header>' + steps(4) + '<div class="ticket-full"><div class="qr" data-qr="' + esc(t.code) + '" role="img" aria-label="Ticket QR code ' + esc(t.code) + '"></div><div class="dot hot" style="font-size:40px">' + esc(t.code) + '</div><p class="soft">Paid and confirmed. ' + esc(e.dateLabel) + ", doors " + esc(e.doors) + ". " + seats + '.</p><p class="small mute">Show this at the door. Turn your screen brightness up.</p></div>';
    }
    if (st === "rejected" || st === "expired") {
      return '<header class="page-head"><h1>Not confirmed</h1><p class="soft">We couldn’t find a transfer with reference <b>' + esc(t.code) + "</b> on our statement, so " + seats + " went back on sale. If you did pay, call us with your transfer details and we’ll sort it out.</p></header>" +
        '<div class="wrap row">' + (help.tel ? '<a class="btn hot" href="tel:' + help.tel + '">Call ' + esc(help.label) + "</a>" : "") + '<a class="btn" href="#tickets">Pick seats again</a></div>';
    }
    if (st === "proof_sent") {
      const c = t.claim || {};
      return '<header class="page-head"><h1>We’re checking</h1><p class="soft">We match every transfer against our bank statement using your reference <b>' + esc(t.code) + "</b>. This usually takes " + esc(pay.confirmHours || "a few hours") + ". " + (S.offline ? "Keep this page and your reference." : "Your QR ticket appears right here the moment it’s confirmed. No need to send anything else.") + "</p></header>" + steps(3) + note() +
        '<div class="wrap"><div class="pay-wait"><i class="pay-pulse"></i><span>Checking your transfer</span></div>' +
        '<div class="pay-card" style="margin-top:14px">' + payRow("You told us", (c.name || "") + (c.bank ? " · " + c.bank : "")) + payRow("Amount", naira(c.amount || amt)) + payRow("Reference", t.code) + "</div>" +
        (help.tel ? '<p class="small" style="margin-top:14px">Taking longer than expected? Call <a href="tel:' + help.tel + '">' + esc(help.label) + "</a> with your reference.</p>" : "") +
        '<details class="pay-more"><summary>Our account details</summary>' + payBox(t) + "</details></div>";
    }
    const until = t.heldUntil ? new Date(t.heldUntil).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }) : "";
    const f = S.myFan || {};
    return '<header class="page-head"><h1>Pay by transfer</h1><p class="soft">' + (S.offline ? "Your order: " + seats + "." : seats + " held for you" + (until ? " until <b>" + esc(until) + "</b>" : "") + ".") + " Transfer, then tell us here. That’s all.</p></header>" + steps(1) + note() +
      '<div class="wrap"><h2 class="pay-h"><span>1</span> Transfer</h2>' +
      '<ol class="pay-how"><li>Copy the account number.</li><li>In your bank app, send exactly <b>' + esc(naira(amt)) + "</b> to <b>" + esc(pay.accountName) + "</b>, " + esc(pay.bank) + '.</li><li>Paste your reference <b>' + esc(t.code) + "</b> in the description (narration).</li></ol>" + payBox(t) +
      '<h2 class="pay-h"><span>2</span> Tell us you’ve sent it</h2>' +
      '<form class="form pay-claim" data-form="claim"><label>Name on the account you paid from<input name="name" required autocomplete="name" value="' + esc((t.claim && t.claim.name) || f.name || t.name || "") + '"></label>' +
      '<label>Bank you paid from<input name="bank" required list="ng-banks" autocomplete="off" placeholder="e.g. GTBank, Opay, Kuda"></label><datalist id="ng-banks">' + BANKS.map((b) => '<option value="' + b + '">').join("") + "</datalist>" +
      '<label>Amount you sent<input name="amount" inputmode="numeric" value="' + amt + '"></label>' +
      '<button class="btn hot pay-go" type="submit">I’ve sent it</button></form>' +
      '<p class="small mute" style="margin-top:12px">We confirm by checking our bank statement, usually within ' + esc(pay.confirmHours || "a few hours") + ". " + (S.offline ? "" : "Your QR ticket then unlocks on this page.") + "</p></div>";
  }
  const BANKS = ["Access Bank", "GTBank", "First Bank", "Zenith Bank", "UBA", "Opay", "Moniepoint", "Kuda", "PalmPay", "Wema Bank", "Fidelity Bank", "FCMB", "Sterling Bank", "Union Bank", "Stanbic IBTC", "Ecobank", "Polaris Bank", "Providus Bank", "Keystone Bank", "Jaiz Bank", "Unity Bank", "Heritage Bank", "Carbon", "VFD", "Paga"];
  function helpLine() { const n = (VS.merged().contact && VS.merged().contact.tickets) || (C.contact && C.contact.tickets) || ""; return { label: n, tel: n.replace(/[^\d+]/g, "") }; }
  function payRow(label, val) { return '<div class="pay-row"><span class="pay-l">' + label + '</span><b class="pay-v">' + esc(val) + "</b></div>"; }
  function drawQR() {
    const box = document.querySelector("[data-qr]");
    if (!box) return;
    const go = () => { box.innerHTML = ""; try { new window.QRCode(box, { text: "VECTOR:" + box.getAttribute("data-qr"), width: 512, height: 512, correctLevel: window.QRCode.CorrectLevel.M }); } catch (e) { box.textContent = box.getAttribute("data-qr"); } };
    if (window.QRCode) return go();
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
    s.onload = go; s.onerror = () => { box.innerHTML = '<span class="dot" style="color:#000;font-size:28px">' + esc(box.getAttribute("data-qr")) + "</span>"; };
    document.head.appendChild(s);
  }
  function doorPage() {
    if (!S.canEdit) return '<header class="page-head"><h1>Door</h1><p class="soft">For Vector’s door team.</p></header>';
    const dt = door && door.ticket ? door.ticket : {};
    const checkedAt = door && door.checked_in_at ? new Date(door.checked_in_at).toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit", hour12: true }) : "";
    const r = door ? '<section class="door-result ' + (door.ok ? "ok" : "no") + '" role="status" style="padding:22px 20px;margin:16px 0;border-radius:16px;font-size:16px;line-height:1.5">' +
      '<div style="font-size:22px;font-weight:900;letter-spacing:.04em;margin-bottom:12px">' + (door.ok ? "✓ CHECKED IN" : door.already ? "ALREADY SCANNED" : "NOT ADMITTED") + '</div>' +
      (dt.name ? '<div style="font-size:21px;font-weight:800;margin:4px 0">' + esc(dt.name) + '</div>' : '') +
      (dt.seats && dt.seats.length ? '<div style="font-size:18px;font-weight:700;margin:4px 0">Seat: ' + esc(dt.seats.join(", ")) + '</div>' : '') +
      (dt.code ? '<div style="font-size:14px;opacity:.85;margin-top:6px">Ticket ' + esc(dt.code) + '</div>' : '') +
      (checkedAt ? '<div style="font-size:15px;font-weight:700;margin-top:8px">Scanned at ' + esc(checkedAt) + '</div>' : '') +
      (!door.ok ? '<div style="font-size:16px;margin-top:8px">' + esc(door.reason || "Check-in unsuccessful.") + '</div>' : '') +
      '</section>' : "";
    return '<header class="page-head"><h1>Door</h1><p class="soft">Scan a ticket QR, or type the code.</p></header>' + r +
      '<div class="wrap"><video class="scan" data-scan playsinline muted hidden></video><div class="row" style="margin:12px 0"><button class="btn hot" data-act="scan">Scan with camera</button></div>' +
      '<form class="form" data-form="door"><label>Ticket code<input name="code" required placeholder="VTV-XXXXXX" autocapitalize="characters"></label><button class="btn led" type="submit">Check in</button></form></div>';
  }

  function eras() {
    const list = catalogue();
    return '<div class="eras" data-eras>' + list.map((e, i) => '<section class="era" data-era="' + i + '" data-color="' + esc(e.color || "#FF5A1F") + '" style="--c:' + esc(e.color || "#FF5A1F") + '"><span class="yr">' + esc(e.year) + "</span><h2>" + esc(e.title) + "</h2>" + (e.note ? '<p class="soft">' + esc(e.note) + "</p>" : "") +
      (e.songs.length ? "<ul>" + e.songs.map((s) => "<li>" + esc(s.t) + (s.ft ? "<small>ft. " + esc(s.ft) + "</small>" : "") + "</li>").join("") + "</ul>" : '<p class="soft" style="margin-top:14px">Songs from this era are coming.</p>') + "</section>").join("") +
      '</div><div class="era-count" data-era-count>01 / ' + p2(list.length) + '</div><div class="era-nav"><button data-act="era-prev" aria-label="Previous era">‹</button><button data-act="era-next" aria-label="Next era">›</button></div>';
  }

  function join() {
    if (S.myFan && VS.needsCode()) return '<header class="page-head"><h1>Join the Pit</h1></header>' + note() + codeStep();
    if (S.myFan) return '<header class="page-head"><h1>You’re in</h1><p class="soft">Drops and ticket news go to ' + esc(S.myFan.phone) + ' first.</p></header><div class="wrap row"><a class="btn hot" href="#tickets">Secure your seat</a><a class="btn" href="#home">CUE-RATED</a></div>';
    return '<header class="page-head"><h1>Join the Pit</h1><p class="soft">Every CUE-RATED drop before anyone else: the venue, each track as it’s revealed, and ticket windows for every edition' + (S.voems.length ? ", plus Vector’s voems" : "") + '.</p></header>' + note() + '<div class="wrap">' + fanForm("join", "Join the Pit") + "</div>";
  }

  function about() {
    const c = C.contact;
    const facts = [["1984", "Born Olanrewaju Ogunmefun in Lagos; raised around MaCarthy Barracks, Onikan, and Lafiaji, Lagos Island."], ["2008", "Philosophy graduate, University of Lagos."], ["2010", "Debut album, State of Surprise."], ["2012", "Headies, Lyricist on the Roll, for “Angeli” ft. 9ice."], ["2016", "Third album, Lafíaji, named after the neighbourhood that raised him."], ["2019", "SXSW showcase, Austin."], ["2020", "BET Hip Hop Awards cypher, the only act representing Nigeria."], ["2025", "Bigbird & Tha Viper, a joint EP with Seun Kuti."], ["2026", "Dad & Dot, with Cynthia Ifie."]];
    return '<header class="page-head"><h1>About Vector</h1></header><div class="prose">' +
      "<p><strong>Vector is a Lagos Island rapper, writer and producer who has spent sixteen years proving bars still matter.</strong> He calls his sound Rapfrobeat: African rappers, rapping on African beats. His records run from battle-ready lyricism to love songs, and his live nights are where it all comes together.</p>" +
      '<ul class="facts">' + facts.map(([y, t]) => '<li><span class="dot">' + y + "</span><span>" + esc(t) + "</span></li>").join("") + "</ul>" +
      "<h2>Booking and press</h2><p>" + (c.booking ? 'Booking: <a href="mailto:' + esc(c.booking) + '">' + esc(c.booking) + "</a><br>" : "Booking: [BOOKING EMAIL]<br>") + (c.press ? 'Press: <a href="mailto:' + esc(c.press) + '">' + esc(c.press) + "</a>" : "Press: [PRESS EMAIL]") + "</p>" +
      "<h2>Press kit</h2><p>Approved photos, cover art and this bio will be downloadable here once Vector’s team sends them.</p></div>";
  }

  function privacy() {
    return '<header class="page-head"><h1>Privacy</h1></header><div class="prose"><span class="draft">Draft for legal review</span>' +
      "<p>This policy explains what this site collects about you, why, and what you can do about it. It is written to follow Nigeria’s Data Protection Act 2023.</p>" +
      "<h2>Who we are</h2><p>The site is run for Vector by [DATA CONTROLLER: COMPANY NAME AND ADDRESS]. Contact: [PRIVACY EMAIL].</p>" +
      "<h2>What we collect</h2><ul><li>Your name, WhatsApp number, email and city when you join the Pit or buy a ticket.</li><li>Your song picks, energy holds and tickets.</li><li>Payment confirmations from Paystack. We never see or store your card details.</li><li>Basic visit statistics, without advertising trackers.</li></ul>" +
      "<h2>Why</h2><ul><li>To send you the voems, news and ticket drops you asked for (your consent).</li><li>To sell and deliver your ticket and let you in at the door (our contract with you).</li><li>To count votes fairly and stop fake accounts (legitimate interest).</li></ul>" +
      "<h2>Who we share it with</h2><p>Only the services that run the site: Paystack (payments), Supabase (database), Vercel (hosting), our email and messaging providers, and the event’s door team. We do not sell your data.</p>" +
      "<h2>How long we keep it</h2><p>Sign-up details until you leave the Pit. Ticket records for [RETENTION PERIOD] for accounting. Then we delete them.</p>" +
      "<h2>Your rights</h2><p>You can ask to see, correct or delete your data, or withdraw consent, at any time: reply STOP to any message or email [PRIVACY EMAIL]. You can also complain to the Nigeria Data Protection Commission.</p></div>";
  }
  function terms() {
    return '<header class="page-head"><h1>Ticket terms</h1></header><div class="prose"><span class="draft">Draft for legal review</span>' +
      "<ul><li>Each ticket admits one person to the seat shown on it. Your QR code is your ticket: don’t share it, because only the first scan gets in.</li>" +
      "<li>Seats are held for 15 minutes while you pay. If payment doesn’t go through, they are released.</li>" +
      "<li>Refunds: [REFUND POLICY]. If the show is cancelled, you get a full refund to the card or account you paid with.</li>" +
      "<li>If the date, venue or lineup changes, we tell you by WhatsApp and email, and [CHANGE POLICY].</li>" +
      "<li>Age: [AGE LIMIT]. Bring ID if asked.</li>" +
      "<li>The venue’s rules apply on the night, including bag checks.</li>" +
      "<li>Tickets bought from anyone other than this site may be fake and won’t be honoured.</li>" +
      "<li>Organiser: [PROMOTER OF RECORD]. Questions: [SUPPORT EMAIL].</li></ul></div>";
  }

  function backstage() {
    if (!S.canEdit) return '<header class="page-head"><h1>Backstage</h1><p class="soft">For Vector’s team.</p></header>';
    const m = VS.merged();
    if (fans === null) { fans = []; VS.listFans().then((x) => { fans = x || []; render(); }).catch(() => {}); }
    const f = (name, label, val, type) => '<label>' + label + '<input name="' + name + '" ' + (type ? 'type="' + type + '"' : "") + ' value="' + esc(val) + '"></label>';
    const nextN = (S.voems[0] ? S.voems[0].n : 0) + 1, latest = S.voems[0];
    const ms = m.milestones.slice().sort((a, b) => a.at - b.at).concat([{}, {}]).slice(0, 6);
    return '<header class="page-head"><h1>Backstage</h1><div class="row"><a class="btn hot" href="#admin">Admin: orders and cues</a><a class="btn" href="#door">Door check-in</a></div></header>' + note() +
      '<div class="stats"><div><b>' + S.pulse.filter((p) => p.joined).length + "</b>in the Pit</div><div><b>" + Object.keys(S.seatsTaken).length + "</b>seats taken</div><div><b>" + S.votes.length + "</b>voters</div><div><b>" + fmt(VS.meterValue()) + "</b>crowd energy</div></div>" +
      '<div class="bs"><h2>Drop a voem</h2><form class="form" data-form="voem">' + f("n", "Number", nextN, "number") + f("title", "Title (optional)", "") + f("date", "Date shown", new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })) +
      '<label>Bars, one line per line<textarea name="lines" required placeholder="Write the bars here"></textarea></label>' + f("audio", "Voice note link (optional)", "") + '<button class="btn hot" type="submit">Publish voem</button></form>' +
      (latest ? '<p style="margin-top:18px;font-weight:600">WhatsApp Channel post for Voem ' + latest.n + ':</p><pre class="copy" data-copy>Voem ' + latest.n + " just dropped.\n\n" + esc(latest.lines.slice(0, 2).join("\n")) + "…\n\nWatch it: " + esc(location.href.split("#")[0] + "#voem-" + latest.n) + '</pre><div class="row"><button class="btn" data-act="copy-post">Copy post</button><button class="btn" data-act="del-voem" data-id="' + esc(latest.id) + '">Delete Voem ' + latest.n + "</button></div>" : "") +
      '<h2>Event</h2><form class="form" data-form="config"><div class="grid2">' + f("title", "Event name", m.event.title) + f("dateLabel", "Date (as shown)", m.event.dateLabel) + f("venue", "Venue", m.event.venue) + f("city", "City", m.event.city) + f("doors", "Doors / time", m.event.doors) + f("closesLabel", "Voting closes line", m.vote.closesLabel) + "</div>" +
      '<label class="check"><input type="checkbox" name="voteOpen" ' + (m.vote.open !== false ? "checked" : "") + "><span>Voting open</span></label>" +
      '<h2>Prices (₦)</h2><div class="grid2">' + C.sections.map((s) => f("price_" + s.id, s.name, m.prices[s.id] || "", "number")).join("") + "</div>" +
      '<h2>Energy milestones</h2><div class="grid2">' + ms.map((x, i) => f("ms_at_" + i, "Target " + (i + 1), x.at || "", "number") + f("ms_label_" + i, "Unlocks", x.label || "")).join("") + "</div>" +
      '<button class="btn hot" type="submit">Save</button></form>' +
      '<h2>Add a song</h2><form class="form" data-form="song">' + f("t", "Title", "") + f("ft", "Featuring (optional)", "") + '<button class="btn" type="submit">Add song</button></form>' +
      '<div class="row" style="justify-content:space-between;align-items:end"><h2>The Pit</h2><button class="btn" data-act="copy">Copy as CSV</button></div>' +
      (fans && fans.length ? '<div class="tablewrap"><table><thead><tr><th>Name</th><th>WhatsApp</th><th>Email</th><th>City</th><th>Ticket</th></tr></thead><tbody>' + fans.map((x) => "<tr><td>" + esc(x.name) + "</td><td>" + esc(x.phone) + "</td><td>" + esc(x.email) + "</td><td>" + esc(x.city) + "</td><td>" + esc(x.ticket ? x.ticket.code : "") + "</td></tr>").join("") + "</tbody></table></div>" : '<p class="soft">No one yet.</p>') + "</div>";
  }

  // ---------- form draft state ----------
  function rememberForm(form) {
    if (!form || !form.matches("form[data-form]")) return;
    const kind = form.getAttribute("data-form");
    formDrafts[kind] = Array.from(form.elements).filter((el) => el.name).map((el) => ({
      name: el.name, type: el.type, value: el.value, checked: el.checked,
    }));
  }
  function restoreFormDrafts() {
    app.querySelectorAll("form[data-form]").forEach((form) => {
      const fields = formDrafts[form.getAttribute("data-form")];
      if (!fields) return;
      fields.forEach((field) => {
        const el = Array.from(form.elements).find((item) => item.name === field.name && item.type === field.type);
        if (!el) return;
        if (field.type === "checkbox" || field.type === "radio") el.checked = field.checked;
        else el.value = field.value;
      });
    });
  }

  // ---------- render ----------
  function render() {
    // Capture the live DOM before replacement; drafts then survive focus/keyboard refreshes.
    app.querySelectorAll("form[data-form]").forEach(rememberForm);
    route();
    document.documentElement.dataset.skin = view === "backstage" ? "" : "poster";
    if (view === "home" && S.mode !== "loading" && window.CueLanding) { window.CueLanding.mount(app); root.style.removeProperty("--hot"); return; }
    delete app.dataset.cue;
    const body = S.mode === "loading" ? '<p class="wrap" style="padding:40px var(--pad)">Loading…</p>'
      : view === "home" && window.CueLanding ? null : { home, site: home, listen, voems, voem, vote, tickets, ticket: ticketPage, door: doorPage, eras, join, about, privacy, terms, backstage, admin: () => (window.VectorAdmin ? window.VectorAdmin.page(note()) : "") }[view]();
    const bar = NOBAR.includes(view) || S.mode === "loading" ? "" : '<a class="ticket-bar" href="#tickets"><span><b class="dot">' + fmt(seatsLeftTotal()) + '</b> seats left</span><span class="wide">Secure your seat</span></a>';
    const cueV = ["tickets", "ticket", "join", "terms", "privacy", "vote", "admin"].includes(view);
    const head = cueV ? '<header class="cp-top"><a class="cp-back" href="#home" aria-label="Back to CUE-RATED">← <span class="pr-c">CUE-</span><span class="pr-r">RATED</span></a><a class="cp-btn sm" href="' + (view === "ticket" ? "#tickets" : "#ticket") + '">' + (view === "ticket" ? "Tickets" : "My ticket") + "</a></header>" : ticker() + top() + menu();
    const tail = cueV ? '<footer class="cue-foot"><a href="#home">CUE-RATED</a><a href="tel:+2349024571669">Contact +234 902 457 1669</a><a href="#site">Vector</a><a href="#terms">Ticket terms</a><a href="#privacy">Privacy</a></footer>' : view === "eras" ? "" : foot();
    app.innerHTML = strip() + head + '<main id="main"' + (bar && !cueV ? ' class="has-bar"' : "") + ">" + body + "</main>" + tail + (cueV ? "" : bar);
    restoreFormDrafts();
    document.title = cueV ? "CUE-RATED by You: Edition 01" : "Vector";
    if (view !== "eras") root.style.removeProperty("--hot");
    fitAll();
    if (view === "eras") watchEras();
    vuPaint();
  }
  function fitAll() {
    document.querySelectorAll("[data-fit]").forEach((el) => {
      const par = el.parentElement, cs = getComputedStyle(par);
      const box = par.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      if (!box) return;
      el.style.fontSize = "100px"; el.style.width = "max-content";
      const w = el.getBoundingClientRect().width || 1;
      el.style.width = ""; el.style.fontSize = Math.min(220, Math.floor((100 * box) / w * 0.99)) + "px";
    });
  }
  let rt; window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(fitAll, 120); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitAll);

  // live clock and crowd-noise meter: touch only their own nodes, never a full render
  let noise = 0.55;
  function vuPaint() {
    const bars = document.querySelectorAll(".vu i");
    if (!bars.length) return;
    const lit = Math.round(noise * bars.length);
    bars.forEach((b, i) => { b.className = i < lit ? (i > bars.length - 6 ? "peak" : "on") : ""; });
  }
  setInterval(() => {
    const v = clockParts();
    document.querySelectorAll("[data-clock]").forEach((el) => { el.textContent = v[Number(el.getAttribute("data-clock"))]; });
  }, 1000);
  setInterval(() => { noise = Math.max(0.3, Math.min(0.9, noise + (Math.random() - 0.5) * 0.16)) * 0.98 + 0.01; vuPaint(); }, 350);

  function watchEras() {
    const strip = document.querySelector("[data-eras]"), count = document.querySelector("[data-era-count]");
    if (!strip) return;
    const n = strip.children.length;
    const on = () => { const i = Math.round(strip.scrollLeft / strip.clientWidth); count.textContent = p2(i + 1) + " / " + p2(n); const c = strip.children[i] && strip.children[i].getAttribute("data-color"); if (c) root.style.setProperty("--hot", c); };
    on();
    strip.addEventListener("scroll", () => requestAnimationFrame(on), { passive: true });
    strip.addEventListener("wheel", (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { strip.scrollBy({ left: e.deltaY }); e.preventDefault(); } }, { passive: false });
  }

  // ---------- hold to charge ----------
  let holdEl = null, holdT0 = 0, holdRaf = 0;
  function holdStart(el) {
    if (Date.now() - lastCharge < 1300) { toast = "Breathe. Hold again in a second."; setToast(); return; }
    holdEl = el; holdT0 = performance.now();
    const step = (t) => { const p = Math.min(1, (t - holdT0) / 1100); el.style.setProperty("--p", p); noise = Math.max(noise, 0.4 + p * 0.55); if (p >= 1) return holdDone(el); holdRaf = requestAnimationFrame(step); };
    holdRaf = requestAnimationFrame(step);
  }
  function holdCancel() { if (!holdEl) return; cancelAnimationFrame(holdRaf); holdEl.style.setProperty("--p", 0); holdEl = null; }
  async function holdDone(el) {
    holdEl = null; lastCharge = Date.now(); noise = 0.98;
    try { navigator.vibrate && navigator.vibrate([30, 40, 60]); } catch (e) {}
    toast = "Your noise don land.";
    const before = VS.meterValue();
    try { await VS.charge(); adlib(); const ms = VS.merged().milestones; if (ms.some((m) => before < m.at && VS.meterValue() >= m.at)) upNepa(); } catch (e) { toast = (e && e.message) || "That one didn’t count. Try again."; }
    setTimeout(() => { toast = ""; }, 2500);
    render();
  }
  let adlibN = 0;
  function adlib(text) {
    const list = C.adlibs && C.adlibs.length ? C.adlibs : ["Ehn!"];
    const el = document.createElement("div");
    el.className = "adlib"; el.setAttribute("aria-hidden", "true");
    el.textContent = text || list[adlibN++ % list.length];
    el.style.setProperty("--r", ((adlibN * 37) % 13 - 6) + "deg");
    el.style.left = (12 + ((adlibN * 29) % 56)) + "%";
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 632 * 4);
  }
  function upNepa() {
    const el = document.createElement("div");
    el.className = "nepa"; el.setAttribute("role", "status");
    el.innerHTML = '<span class="wide">UP NEPA!</span><span>The room just lit. Check the drops.</span>';
    document.body.appendChild(el);
    try { navigator.vibrate && navigator.vibrate([60, 60, 120]); } catch (e) {}
    setTimeout(() => el.remove(), 632 * 4);
  }
  function setToast() { const t = document.querySelector("[data-toast]"); if (t) t.textContent = toast; }

  // ---------- voem image ----------
  async function voemImage(v) {
    const W = 1080, H = 1350, P = 80, c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d"), hot = getComputedStyle(root).getPropertyValue("--hot").trim() || "#FF5A1F";
    try { await document.fonts.load("900 100px Archivo"); await document.fonts.load("900 60px Doto"); } catch (e) {}
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += 4) { g.fillStyle = "#0e0e0e"; g.fillRect(0, y, W, 2); }
    g.fillStyle = hot; g.font = "900 64px Doto, monospace"; g.textBaseline = "top"; g.fillText("VOEM " + p2(v.n), P, P);
    g.fillStyle = "#9A9A95"; g.font = "600 30px Archivo, Arial"; g.textAlign = "right"; g.fillText(v.date || "", W - P, P + 18); g.textAlign = "left";
    const lines = v.lines.filter(Boolean).map((l) => l.toUpperCase());
    const sizes = lines.map((l) => { g.font = "900 100px Archivo, Arial Black, sans-serif"; return Math.min(210, (100 * (W - 2 * P)) / g.measureText(l).width); });
    let y = Math.max(P + 140, (H - sizes.reduce((a, s) => a + s * 0.95, 0)) / 2);
    lines.forEach((l, i) => { g.font = "900 " + sizes[i] + "px Archivo, Arial Black, sans-serif"; g.fillStyle = i === lines.length - 1 ? hot : "#F4F4F0"; g.fillText(l, P, y); y += sizes[i] * 0.95; });
    g.fillStyle = "#F4F4F0"; g.font = "800 32px Archivo, Arial"; g.textBaseline = "bottom"; g.fillText("VECTOR. PULL UP.", P, H - P);
    return c.toDataURL("image/png");
  }

  // ---------- door scanning ----------
  let scanStream = null;
  async function startScan() {
    const video = document.querySelector("[data-scan]");
    if (!("BarcodeDetector" in window) || !navigator.mediaDevices) { flash = { text: "This phone can’t scan here. Type the code instead.", bad: true }; return render(); }
    try {
      scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      video.srcObject = scanStream; video.hidden = false; await video.play();
      const det = new window.BarcodeDetector({ formats: ["qr_code"] });
      const loop = async () => {
        if (!scanStream) return;
        const codes = await det.detect(video).catch(() => []);
        if (codes.length) { stopScan(); return checkIn(codes[0].rawValue.replace(/^VECTOR:/, "")); }
        requestAnimationFrame(loop);
      };
      loop();
    } catch (e) { flash = { text: "Camera blocked. Type the code instead.", bad: true }; render(); }
  }
  function stopScan() { if (scanStream) scanStream.getTracks().forEach((t) => t.stop()); scanStream = null; }
  async function checkIn(code) {
    try { door = await VS.checkIn(code); } catch (e) { door = { ok: false, reason: e.message || "Check-in failed." }; }
    try { navigator.vibrate && navigator.vibrate(door.ok ? 60 : [80, 60, 80]); } catch (e) {}
    render();
  }

  // ---------- events ----------
  function readFan(form) {
    const d = Object.fromEntries(new FormData(form).entries()), phone = VS.cleanPhone(d.phone);
    if (phone.replace("+", "").length < 10) throw new Error("Add your full WhatsApp number, with country code.");
    if (!d.consent) throw new Error("Tick the box so we can send you updates.");
    return { name: String(d.name || "").trim().slice(0, 80), phone, email: String(d.email || "").trim().slice(0, 120), city: String(d.city || "").trim().slice(0, 60), consent: true, at: new Date().toISOString() };
  }
  document.addEventListener("pointerdown", (e) => { const h = e.target.closest("[data-hold]"); if (h) { e.preventDefault(); h.setPointerCapture && h.setPointerCapture(e.pointerId); holdStart(h); } });
  ["pointerup", "pointercancel"].forEach((t) => document.addEventListener(t, () => holdCancel()));
  document.addEventListener("contextmenu", (e) => { if (e.target.closest("[data-hold]")) e.preventDefault(); });
  document.addEventListener("keydown", (e) => {
    if ((e.key === " " || e.key === "Enter") && e.target.matches && e.target.matches("[data-hold]") && !e.repeat) { e.preventDefault(); holdStart(e.target); }
    if (e.key === "Escape" && menuOpen) { menuOpen = false; render(); }
  });
  document.addEventListener("keyup", (e) => { if ((e.key === " " || e.key === "Enter") && e.target.matches && e.target.matches("[data-hold]")) holdCancel(); });

  document.addEventListener("click", async (e) => {
    const seat = e.target.closest("[data-seat]");
    if (seat) {
      const id = seat.getAttribute("data-seat");
      if (selected.has(id)) selected.delete(id); else if (selected.size < C.maxSeatsPerOrder) selected.add(id); else flash = { text: "That’s " + C.maxSeatsPerOrder + " seats, the most per order.", bad: true };
      const y = window.scrollY; render(); window.scrollTo(0, y); return;
    }
    const go = e.target.closest("[data-sec-go]");
    if (go) activeSec = go.getAttribute("data-sec-go");
    const bookArea = e.target.closest('[data-act="book-sec"]');
    if (bookArea) { bookSec = bookArea.getAttribute("data-sec"); render(); return; }
    const sec = e.target.closest("[data-sec]");
    if (sec) { activeSec = sec.getAttribute("data-sec"); const y = window.scrollY; render(); window.scrollTo(0, y); return; }
    const pf = e.target.closest("[data-pref]");
    if (pf) { store.set("vector-platform", pf.getAttribute("data-pref")); setTimeout(render, 50); return; }
    const a = e.target.closest("[data-act]");
    if (!a) return;
    const act = a.getAttribute("data-act");
    if (act === "menu") { menuOpen = !menuOpen; render(); return; }
    if (act === "book-sec") { bookSec = a.getAttribute("data-sec"); render(); return; }
    if (act === "book-qty") { bookQty = Math.max(1, Math.min(C.maxSeatsPerOrder || 6, bookQty + Number(a.getAttribute("data-d")))); render(); return; }
    if (act === "copy-val") { const v = a.getAttribute("data-val"); navigator.clipboard.writeText(v).then(() => { a.textContent = "Copied"; setTimeout(() => (a.textContent = "Copy"), 1500); }, () => { flash = { text: v }; render(); }); return; }
    if (act === "era-prev" || act === "era-next") { const s = document.querySelector("[data-eras]"); s.scrollBy({ left: (act === "era-next" ? 1 : -1) * s.clientWidth, behavior: "smooth" }); return; }
    if (act === "replay") { dropRun++; render(); return; }
    if (act === "scan") return startScan();
    if (act === "resend") { try { await VS.requestCode(S.myFan.phone); flash = { text: "New code sent." }; } catch (err) { flash = { text: err.message, bad: true }; } render(); return; }
    if (act === "play") { new Audio(a.getAttribute("data-src")).play().catch(() => { flash = { text: "Couldn’t play the voice note.", bad: true }; render(); }); return; }
    if (act === "saveimg") {
      const v = S.voems.find((x) => x.n === Number(a.getAttribute("data-n"))), url = await voemImage(v);
      const link = document.createElement("a"); link.href = url; link.download = "vector-voem-" + v.n + ".png"; try { link.click(); } catch (err) {}
      const o = document.createElement("div"); o.className = "shot"; o.innerHTML = '<img alt="Voem ' + v.n + ' as an image" src="' + url + '"><p>Long-press or right-click the image to save it.</p><button class="btn led" data-act="close-shot">Close</button>';
      document.body.appendChild(o); return;
    }
    if (act === "close-shot") { a.closest(".shot").remove(); return; }
    if (act === "copy" || act === "copy-post") {
      let text;
      if (act === "copy") { const rows = [["name", "whatsapp", "email", "city", "ticket", "seats"]].concat((fans || []).map((f) => [f.name, f.phone, f.email, f.city, f.ticket ? f.ticket.code : "", f.ticket ? (f.ticket.seats || []).join(" ") : ""])); text = rows.map((r) => r.map((c) => '"' + String(c || "").replace(/"/g, '""') + '"').join(",")).join("\n"); }
      else text = document.querySelector("[data-copy]").textContent;
      navigator.clipboard.writeText(text).then(() => { flash = { text: "Copied." }; render(); }, () => { flash = { text: "The browser blocked copying. Select the text and copy it.", bad: true }; render(); });
      return;
    }
    if (act === "copy-crew") { navigator.clipboard.writeText(a.getAttribute("data-link")).then(() => adlib("Gbas!"), () => {}); flash = { text: "Link copied. Send am to your people." }; render(); return; }
    if (act === "del-voem") { await VS.deleteVoem(a.getAttribute("data-id")); flash = { text: "Voem deleted." }; render(); }
  });
  // Record each keystroke immediately, before any async store refresh can trigger a render.
  document.addEventListener("input", (e) => {
    const form = e.target.closest("form[data-form]");
    if (form) rememberForm(form);
  });
  document.addEventListener("change", (e) => {
    const form = e.target.closest("form[data-form]");
    if (form) rememberForm(form);
    const p = e.target.closest("[data-pick]");
    if (!p) return;
    const id = p.getAttribute("data-pick");
    if (p.checked) { if (picks.size < VS.picksAllowed()) picks.add(id); } else picks.delete(id);
    const y = window.scrollY; render(); window.scrollTo(0, y);
  });
  document.addEventListener("submit", async (e) => {
    const form = e.target.closest("form[data-form]");
    if (!form) return;
    e.preventDefault();
    const kind = form.getAttribute("data-form"), btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    const d = Object.fromEntries(new FormData(form).entries());
    try {
      if (kind === "join") {
        const fan = readFan(form);
        await VS.join(fan);
        delete formDrafts[kind];
        if (VS.needsCode()) { await VS.requestCode(fan.phone); flash = { text: "Code sent to " + fan.phone + "." }; }
        else { flash = { text: "You’re in the Pit. Drops come to you first." }; location.hash = "#home"; }
      }
      if (kind === "code") { await VS.verifyCode(S.myFan.phone, String(d.code || "").trim()); flash = { text: "Number verified." }; location.hash = "#home"; }
      if (kind === "claim") {
        const amt = Number(String(d.amount || "").replace(/[^\d.]/g, "")) || 0;
        await VS.claimPaid({ name: String(d.name || "").trim().slice(0, 80), bank: String(d.bank || "").trim().slice(0, 40), amount: amt });
        flash = { text: "Thanks. We’ll match your transfer and unlock your ticket here." };
      }
      if (kind === "book") {
        const r = await VS.book(bookSec, bookQty, readFan(form));
        delete formDrafts[kind];
        flash = { text: "Order started. Your reference is " + r.ticket.code + "." };
        location.hash = "#ticket"; return;
      }
      if (kind === "reserve") {
        const r = await VS.reserve(Array.from(selected), readFan(form)); selected = new Set();
        if (!(r.missed && r.missed.length)) delete formDrafts[kind];
        const n = VS.merged().vote.ticketPicks;
        flash = r.missed && r.missed.length ? { text: "Done, but " + r.missed.join(", ") + " went to someone else first.", bad: true }
          : { text: "Seats reserved. Your reference is " + r.ticket.code + "." };
        if (!(r.missed && r.missed.length)) { location.hash = "#ticket"; return; } // the hashchange render shows the payment page with this message
      }
      if (kind === "vote") { await VS.vote(Array.from(picks).slice(0, VS.picksAllowed())); flash = { text: "Locked in. Watch the wall move." }; adlib("Na so!"); }
      if (kind === "door") { await checkIn(d.code); return; }
      if (kind === "voem") {
        const lines = String(d.lines || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 12);
        if (!lines.length) throw new Error("Add at least one line of bars.");
        await VS.saveVoem({ n: Number(d.n), title: String(d.title || "").trim(), date: String(d.date || "").trim(), lines, audio: String(d.audio || "").trim() });
        flash = { text: "Voem " + d.n + " is live. Copy the WhatsApp post below." };
      }
      if (kind === "config") {
        const prices = {}; C.sections.forEach((s) => { if (d["price_" + s.id]) prices[s.id] = Number(d["price_" + s.id]); });
        const milestones = []; for (let i = 0; i < 6; i++) { const at = Number(d["ms_at_" + i]), label = String(d["ms_label_" + i] || "").trim(); if (at > 0 && label) milestones.push({ at, label }); }
        await VS.saveConfig({ event: { title: d.title, dateLabel: d.dateLabel, venue: d.venue, city: d.city, doors: d.doors }, vote: { open: !!d.voteOpen, closesLabel: d.closesLabel }, prices, milestones });
        flash = { text: "Saved." };
      }
      if (kind === "song") {
        const t = String(d.t || "").trim(); if (!t) throw new Error("Add a song title.");
        const id = "x-" + t.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
        await VS.saveConfig({ extraSongs: VS.merged().extraSongs.filter((s) => s.id !== id).concat([{ id, t, ft: String(d.ft || "").trim() }]) });
        flash = { text: "Added " + t + "." };
      }
    } catch (err) { flash = { text: (err && err.message) || "Something went wrong. Try again.", bad: true }; }
    render();
  });

  // ---------- analytics (only when configured) ----------
  (function analytics() {
    const a = C.analytics || {};
    if (a.plausibleDomain) { const s = document.createElement("script"); s.defer = true; s.src = "https://plausible.io/js/script.hash.js"; s.setAttribute("data-domain", a.plausibleDomain); document.head.appendChild(s); }
    if (a.ga4Id) { const s = document.createElement("script"); s.async = true; s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(a.ga4Id); document.head.appendChild(s); window.dataLayer = window.dataLayer || []; window.gtag = function () { window.dataLayer.push(arguments); }; window.gtag("js", new Date()); window.gtag("config", a.ga4Id); }
  })();

  const typing = () => { const a = document.activeElement; return a && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && a.type !== "checkbox")); };
  window.VectorApp = { seatsLeft, secSeats, seatsLeftTotal, priceOf, fmt, esc, daysLeft, adlib, naira, waLink, catalogue: () => catalogue(), render: () => render(), flash: (f) => { flash = f; } };
  window.addEventListener("hashchange", () => { picks = null; menuOpen = false; door = null; stopScan(); if (location.hash === "#backstage") fans = null; render(); window.scrollTo(0, 0); });
  VS.on(() => { if (holdEl) return; if (typing()) { pending = true; return; } render(); });
  document.addEventListener("focusout", () => setTimeout(() => { if (pending && !typing()) { pending = false; render(); } }, 50));
  render();
  VS.init();
})();
