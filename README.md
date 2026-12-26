# VibeKnot — anonymous 1:1 text chat

Standalone website (not a Muse artifact). Node + Express + Socket.IO.
No sign-up, no profiles, **no message storage** — messages are relayed live in memory only.

Features: 18+ confirmation, I am Male/Female + Connect with Anyone/Male-only/Female-only (all free) + optional age band,
random queue matching within your requested choice, typing indicator, icebreakers,
Skip (never rematches the same person), Report (3 reports = disconnect),
phone/email/link blocking, online + waiting counts, per-user rate limiting.

## Run locally

```bash
cd app
npm install
npm start          # http://localhost:3000
npm test           # socket matching smoke test
```

Open the page in two browser windows (or phone + laptop) to get matched —
there are no bots, so one visitor alone waits in the queue.

## Deploy free — pick ONE

You need a free account on one of these. Nothing here costs money on the free tier,
but free tiers sleep when idle (first visit after a break can take ~30–60s to wake).

### Option A: Render (recommended — supports WebSockets, free)
1. Push this `app/` folder to a GitHub repo (free GitHub account).
2. render.com → sign up with GitHub → **New → Web Service** → pick the repo.
3. Settings: Runtime **Node**, Build `npm install`, Start `npm start`, Plan **Free**.
   (Or use the included `render.yaml`: New → Blueprint.)
4. Deploy → you get `https://vibeknot-xxxx.onrender.com`. Share that link.

### Option B: Railway
1. Push `app/` to GitHub.
2. railway.app → **New Project → Deploy from GitHub repo**.
3. Railway auto-detects Node and runs `npm start`. Add a public domain under
   Settings → Networking → Generate Domain.
Note: Railway's free trial credit is limited; after it ends a small paid plan may be needed.

### Option C: Vercel — NOT suitable as-is
Vercel serverless functions do not keep long-lived Socket.IO connections reliably.
Use Render/Railway for this app. (Vercel would need a rewrite to a hosted
realtime service like Pusher/Ably — a later option if traffic grows.)

## Environment variables
- `PORT` — set automatically by Render/Railway. Locally defaults to 3000.
- `ALLOWED_ORIGINS` — optional, comma-separated, only if the frontend is hosted
  on a different domain than the server. Leave empty for same-domain hosting.

## Custom domain later
Buy a domain (~₹800/yr, e.g. vibeknot.in) at any registrar, then in
Render → Settings → Custom Domains add it and create the DNS record Render shows.
Free HTTPS is automatic. No code change needed.

## Scaling / safety notes (read before promoting)
- Single in-memory instance: fine for early traffic. Queue/matches reset on restart.
  For multiple instances later, add Socket.IO Redis adapter + sticky sessions.
- Moderation is basic (report + contact blocking + rate limits). Before pushing
  traffic: add a Terms/Privacy page, a contact email for abuse reports, and consider
  a profanity/CSAM keyword filter and IP-based bans. Indian IT Rules may require a
  grievance contact once you operate publicly at scale — get advice before monetising.
- Age check is a self-declaration checkbox only, same as most small chat sites.

## Files
- `server.js` — Express + Socket.IO matching/safety logic
- `public/` — frontend (index.html, style.css, app.js), dark purple VibeKnot theme
- `test.js` — local smoke test (`npm test`)
- `render.yaml` — one-click Render blueprint
