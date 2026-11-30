// Vector — site configuration and starter catalogue.
// Everything here is a DEFAULT. Live values (venue, dates, target) are edited in #backstage
// and stored in the database; these only show until the team sets them.
window.VECTOR_CONFIG = {
  // Official links. NEEDS CONFIRMATION from Vector's team: Spotify and Apple Music fall back to search links.
  music: {
    latest: { title: "Dad & Dot", ft: "Cynthia Ifie", year: "2026", note: "New single, out now." },
    links: {
      spotify: "", apple: "", audiomack: "", boomplay: "",
      youtube: "https://www.youtube.com/channel/UCJlarCDxu3xAGrRMLZsANew",
      soundcloud: "https://soundcloud.com/vectorthaviper",
      deezer: "https://www.deezer.com/artist/197841",
    },
    spotifyArtistId: "", // set to show the Spotify player on the Listen page
    youtubeVideoId: "",  // set to show a video on the Listen page
  },

  contact: { tickets: "+234 902 457 1669", booking: "", press: "", instagram: "", x: "", tiktok: "" }, // tickets line from the official poster; others NEED CONFIRMATION

  analytics: { plausibleDomain: "", ga4Id: "" },

  // Pay by bank transfer with the order's reference in the narration; the fan taps "I've sent it" on the site; an admin matches the bank statement in #admin.
  // The admin can change all of this in #admin → Payment settings without touching code.
  payment: {
    bank: "Access Bank (Diamond)",
    accountName: "GRAP ENTERTAINMENT LIMITED",
    accountNumber: "0076717007",
    holdHours: 24,                // seats stay held this long while we wait for proof
    confirmHours: "a few hours",  // what we promise fans about confirmation time
  },

  // The fan who curates each edition. Line and photo are optional; the team fills them in #admin.
  curator: { name: "YomYom", line: "Picked to curate Edition 01. Fourteen tracks, their order, one night." },

  requirePhoneCode: false, // switch on once an SMS or WhatsApp code provider is set up in Supabase

  // Production backend. Leave empty for preview mode.
  supabaseUrl: "https://quvrlfvgcgcaddjkelbm.supabase.co",
  supabaseAnonKey: "sb_publishable_WCccBQJEVUCWKE4qiu0yDw_-nv16SM9",
  paystackPublicKey: "",

  event: {
    title: "CUE-RATED by You: Edition 01",
    dateISO: "2027-01-01",
    dateLabel: "Friday, 1 January 2027",
    city: "Lagos",
    venue: "J. Randle Centre",
    address: "Onikan, Lagos Island", // used for directions
    mapsQuery: "J. Randle Centre for Yoruba Culture and History, Onikan, Lagos",
    doors: "6 PM", // from the official poster
    experience: "Edition 01", // CUE-RATED by You runs quarterly; each edition has its own fan curator
    rally: "Pull up.",
  },

  // CUE-RATED by You: Vector's quarterly show. Each edition, one fan curates a 14-track set and Vector performs it with the crowd.
  series: {
    name: "CUE-RATED by You",
    editions: [
      { n: 1, label: "1 January 2027", curator: "YomYom", status: "Tickets on sale" },
      { n: 2, label: "April 2027", curator: "", status: "Date soon" },
      { n: 3, label: "July 2027", curator: "", status: "Date soon" },
      { n: 4, label: "October 2027", curator: "", status: "Date soon" },
    ],
  },
  // Edition 01's set: 14 cues. Fill title when a track is revealed. SAMPLE reveal dates (one every 3 days); the team confirms.
  cues: ["20 Nov", "23 Nov", "26 Nov", "29 Nov", "2 Dec", "5 Dec", "8 Dec", "11 Dec", "14 Dec", "17 Dec", "20 Dec", "23 Dec", "26 Dec", "On the night"].map((d, i) => ({ n: i + 1, title: "", reveal: d })),

  // The drops: reveals on the countdown. Leave value empty until it's announced. SAMPLE order and dates.
  reveals: [
    { id: "venue", label: "Venue", value: "J. Randle Centre", when: "" },
    { id: "guest", label: "Special guest", value: "", when: "Unlocks at 15,000 hype" },
    { id: "set", label: "Set length", value: "", when: "Revealed 10 December" },
    { id: "after", label: "After-party", value: "", when: "Ticket holders find out 28 December" },
  ],

  // Know before you go. NEEDS CONFIRMATION from the promoter.
  know: [
    { q: "Doors", a: "6 PM." },
    { q: "Age", a: "[AGE LIMIT]. Bring ID." },
    { q: "Dress code", a: "Come jiggy. New Year's Day fits." },
    { q: "Venue", a: "J. Randle Centre, Onikan, Lagos Island." },
    { q: "Your ticket", a: "A QR code by email and on this site. One scan per ticket." },
  ],

  // Ad-lib stickers that pop on fan actions. Placeholders until his team sends his real ad-libs.
  adlibs: ["Ehn!", "Gbas!", "Jiggy!", "Bars!", "Na so!", "Lit!"],

  vote: {
    open: false, // paused: CUE-RATED sets are fan-curated
    fanPicks: 1,      // every fan who joins can pick 1 song
    ticketPicks: 5,   // ticket holders can pick 5 songs
    closesLabel: "Voting closes Monday, 28 December",
  },

  unlock: { target: 1000, reward: "" }, // legacy; milestones below replace it

  // Crowd energy milestones. SAMPLE numbers and rewards — Vector's team sets the real ones in #backstage.
  milestones: [
    { at: 2500, label: "Venue revealed early" },
    { at: 15000, label: "Special guest revealed" },
    { at: 30000, label: "Extra song added to the set" },
  ],

  // Photos from Vector's team (black and white preferred). Leave empty: pages stay typographic.
  photos: [{ src: "img/vector-red.jpg", alt: "Vector, seated, looking into the camera against a red backdrop" }], // full-site hero. Photos: Tobiswrld
  cuePhotos: {
    hero: { src: "img/vector-hands", alt: "Vector under amber light, held up by many hands" },
    live: { src: "img/vector-spotlight", alt: "Vector in silhouette under a stage spotlight" },
    credit: "Photos: Tobiswrld",
  },
  heroVideo: "", // e.g. "assets/stage-loop.mp4" (muted loop, under 3 MB)
  audioClip: "", // e.g. "assets/home-clip.mp3"

  maxSeatsPerOrder: 6,

  // SAMPLE layout until the venue plan is confirmed. Default price is the poster's 20K naira; #backstage can override per section.
  sections: [
    { id: "T", name: "Tables", rows: ["T1", "T2", "T3", "T4"], seats: 8, price: 20000 },
    { id: "F", name: "Front", rows: ["A", "B", "C", "D"], seats: 16, price: 20000 },
    { id: "M", name: "Main", rows: ["E", "F", "G", "H", "J", "K"], seats: 20, price: 20000 },
    { id: "B", name: "Back", rows: ["L", "M", "N", "P"], seats: 22, price: 20000 },
  ],

  // Eras: dates and songs from public sources. Vector's team confirms and extends in #backstage.
  eras: [
    { id: "sos", color: "#E2231A", year: "2010", title: "State of Surprise", note: "Debut album, released 29 October 2010.",
      songs: [{ id: "kilode", t: "Kilode", ft: "Emmsong" }, { id: "mary-jane", t: "Mary Jane" }] },
    { id: "second-coming", color: "#D9A21B", year: "2011–12", title: "The Second Coming", note: "“Angeli” won Lyricist on the Roll at the 2012 Headies.",
      songs: [{ id: "angeli", t: "Angeli", ft: "9ice" }, { id: "mr-vector", t: "Mr. Vector", ft: "Jazzy" }, { id: "born-leader", t: "Born Leader", ft: "Mavado" }] },
    { id: "king-kong", color: "#2F5BD3", year: "2015", title: "King Kong", note: "Single with remixes featuring Phyno, Reminisce and Sarkodie.",
      songs: [{ id: "king-kong", t: "King Kong" }] },
    { id: "lafiaji", color: "#1E8A5A", year: "2016", title: "Lafíaji", note: "Third album, rooted in Lafiaji, Lagos Island, where he grew up.",
      songs: [] },
    { id: "vbt", color: "#E8641C", year: "2019", title: "Vibes Before Teslim", note: "EP year.",
      songs: [{ id: "tetracycling", t: "Tetracycling" }, { id: "judas-the-rat", t: "Judas The Rat" }] },
    { id: "teslim", color: "#BFA27A", year: "2022", title: "Teslìm: The Energy Still Lives in Me", note: "Album, 2022.",
      songs: [{ id: "my-name", t: "My Name" }, { id: "clowns", t: "Clowns" }] },
    { id: "lover-boy", color: "#D9467A", year: "2024", title: "Teslim: A Lover Boy PTSD", note: "10-track album with Tiwa Savage, Niniola and Bella Shmurda.",
      songs: [{ id: "cant-come-close", t: "Can't Come Close" }] },
    { id: "bigbird", color: "#C9B200", year: "2025", title: "Bigbird & Tha Viper", note: "Joint EP with Seun Kuti (Bigbird Kuti), released 5 September 2025.",
      songs: [{ id: "the-matter", t: "The Matter", ft: "Bigbird Kuti" }, { id: "opps", t: "Opp(s)", ft: "Bigbird Kuti, Odumodublvck" }] },
    { id: "now", color: "#7FA7D9", year: "2026", title: "Dad & Dot", note: "Single with Cynthia Ifie, released 9 October 2026.",
      songs: [{ id: "dad-and-dot", t: "Dad & Dot", ft: "Cynthia Ifie" }] },
    { id: "favourites", color: "#E9E5DC", year: "Fan favourites", title: "Most streamed", note: "His most-played records right now.",
      songs: [{ id: "early-momo", t: "Early Momo", ft: "GoodGirl LA" }, { id: "gasoline", t: "GASOLINE", ft: "Odumodublvck" },
              { id: "mercy", t: "Mercy", ft: "Seyi Vibez" }, { id: "photocopy-reimagined", t: "Photocopy Reimagined", ft: "ID Cabasa, 9ice" },
              { id: "adurah", t: "Adurah" }] },
  ],
};
