# CUE-RATED: Vector, Edition 01

Event site for CUE-RATED (vector.wacpeople.com). Static: no build step. Art direction: WACPEOPLE.

- `index.html`, `styles.css`: the poster system (red, yellow, thin CUE- / heavy RATED)
- `cue.js`: landing page, scroll motion, the 14 cues
- `app.js`: tickets, pay-by-transfer checkout, my ticket, door, full Vector site
- `admin.js`: orders desk (#admin): confirm transfers, match bank statement, reveal cues
- `store.js`: data layer (Supabase when configured, otherwise local)
- `config.js`: event facts, prices, payment account. Never put secret keys here.
- `supabase/schema.sql`: database, run once in the Supabase SQL editor

Hosted on GitHub Pages; `CNAME` holds the custom domain.
