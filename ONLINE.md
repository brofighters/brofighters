# ONLINE.md — online play spec

Decided by Galvin 2026-12-07. This is the source of truth for network mode.
If a later instruction contradicts this file, ask which wins, then update it.

## Product decisions (Galvin's)

| Decision | Value |
|---|---|
| Online play | **Approved — build now** (Galvin 2026-12-07, overriding his earlier "after bug fixes"; supersedes the old "optional future, not planned" note) |
| Players per online room | **Up to 8** (local couch play keeps its own limit) |
| Platform | **PC and phone browsers** (PC-only rule lifted by Galvin 2026-12-07). PC: keyboard or game controller. Phone: on-screen touch buttons, landscape full screen — spec in MOBILE.md. |
| Delivery | **Pure browser, no installer.** Friends open a link; the browser downloads the art once and keeps it cached. |
| Hosting | **Cloudflare Workers + Durable Objects, free plan** (same setup as Jio Kaki) |
| Audience / lag | Friends in Singapore. Galvin accepted the expected lag (~20-50 ms round trip). |
| Joining | One player creates a room, others type a short room code. |
| Cloudflare account | **New dedicated account** (created 2026-12-07), separate from Jio Kaki — Bro Fighters gets its own full free allowance. |
| Game address | **brofighters.galvingames.workers.dev** — Worker named `brofighters` on account subdomain `galvingames`. Moved in the Cloudflare account (not from this repo) on 2026-12-07 evening; was play.brofighters.workers.dev (Worker `play`), which no longer resolves. Room storage is still named `play_Room`. Invite links use whatever address the game is opened from, so they follow automatically; brofighters.pages.dev forwards to the new address (2026-12-08). |
| Home address | **galvingames.pages.dev** (Galvin 2026-12-08) — the Galvin Games hub listing all his games; it links to brofighters.galvingames.workers.dev. Its files are NOT in this repo and `npm run deploy:cf` never touches it. The old home brofighters.pages.dev (Pages project `brofighters`, `cloudflare/home/`) stays as a forwarder to the game so old links keep working. |

### Deploy login (this PC)

The PC's global Cloudflare login (wrangler) belongs to the **Jio Kaki** account
and must stay that way. Bro Fighters keeps its own separate login inside the
project (gitignored), so deploying one game never touches the other.

Set up and verified 2026-12-07:
- Account ID `6507bfd54bc46f68f29788feac4d319d` (Galvin's heygalvinbay Cloudflare login).
- Login lives in `.cf-auth/` (gitignored). Every wrangler command for this
  project must run with `XDG_CONFIG_HOME=<repo>/.cf-auth` and
  `CLOUDFLARE_ACCOUNT_ID=6507bfd54bc46f68f29788feac4d319d`. Without them,
  wrangler uses the global Jio Kaki login and deploys to the wrong account.
- If the login expires: run `wrangler login --browser=false` with those env
  vars, give Galvin the printed link for the heygalvinbay Chrome profile.
  The link dies after 2 minutes; only generate it when he says he's ready.
- workers.dev subdomain: **brofighters** claimed (Cloudflare auto-assigned
  `heygalvinbay`; swapped while the account had no Workers).
- Pages project **brofighters** created on classic Pages (`--force` once, at
  creation only) so it gets a `.pages.dev` address. Live after first deploy.
- wrangler 4 is a devDependency of this repo.

### Deploying (live since 2026-12-07)

- **`npm run deploy:cf`** — builds and deploys both. `-- game` or `-- home` for one.
  Script: `scripts/deploy-cloudflare.mjs` (sets the account + login env vars).
- Game: Worker `play` (config `wrangler.jsonc`) serves a root-path build in
  `dist-cf/` (gitignored). Currently the offline/local game; the online room
  server will be added to this same Worker.
- Home: `cloudflare/home/` → Pages `brofighters`, a **302** (temporary) redirect
  to the game, so it can become a real landing page later without browsers
  being stuck on a cached redirect.
- Not automatic: pushing to GitHub still only updates the old GitHub Pages copy.
  Cloudflare updates only when `npm run deploy:cf` is run.

## Technical decisions (Claude's)

- **Server is the referee.** One Durable Object per room runs the same `step()`
  simulation from `src/sim/` at 60 Hz and sends the resulting state to every player.
  Clients never decide outcomes, so they cannot desync.
- **Own fighter responds instantly** (client-side prediction); other fighters are
  shown from server state with interpolation. Corrections may cause small "snaps"
  when a connection hiccups — accepted trade-off.
- **Clients send input only when their buttons change**, never every tick. This is
  what keeps us inside the free plan (see budget below). Do not change this
  without redoing the budget.
- **One link.** The game's web files and the room server deploy together to
  Cloudflare (static assets + Worker), like Jio Kaki. GitHub Pages copy can stay
  as the local/offline build or redirect.
- The sim module stays DOM-free and shared verbatim between browser and Worker.

## Build phases

### Phase 1 — rooms + room codes (DONE + live 2026-12-07)

How to test:
- Local: `npm run dev:cf` (or preview config `online-local`) → http://localhost:8787.
  Open 2+ tabs. Background tabs don't redraw, so front a tab before clicking.
- Headless: `node scripts/online-smoke.mjs [url]` — 14 checks (8 seats, full,
  not found, host hand-off, room wipe). Default url is local; pass
  https://brofighters.galvingames.workers.dev to check live.
- Debug: browser console `__brofightersNet.log` shows the connection history.
- Server types check with `npx tsc -p tsconfig.worker.json` (main tsconfig
  excludes `src/server`).

Goal: friends on different PCs gather in the same online room before fighting.

Steps:
1. Room server: Worker routes `POST /api/rooms` (makes a 4-letter code) and
   `GET /api/rooms/<CODE>/ws` (WebSocket into that room's Durable Object).
   Hibernating WebSockets so an idle lobby costs no duration.
2. Shared message format in `src/net/protocol.ts` (pure, used by both sides).
3. Client: main menu "Play Online" → enter name → Create room / Join with code
   → lobby showing the code, every player's name + chosen bro, live.
4. Local test with several tabs (`wrangler dev` + Vite proxy), then deploy.

Success criteria:
- Create a room → a 4-letter code appears (letters only, no look-alikes I/O/L).
- A second and third browser join with that code and all see each other's names
  and bro choices update live.
- 9th player is refused ("Room is full"); unknown code says "Room not found".
- Closing a tab removes that player for everyone; if the host leaves, the next
  player becomes host. Empty rooms are wiped so codes get reused.
- Offline/couch play unchanged. GitHub Pages copy says online is only at
  brofighters.galvingames.workers.dev.

Not in phase 1: the fight itself over the network (phase 2), reconnect (phase 3).

### Phase 2 — online fights (DONE + live 2026-12-07, commit fd939a7)

As built:
- `src/net/netplay.ts` shared core (button bits, `advanceFrame`, state copy),
  `src/net/matchHost.ts` server referee, `src/net/clientMatch.ts` browser copy
  + prediction, `src/server/room.ts` runs MatchHost on an 8 ms timer.
- In a fight, every input device on that PC/phone counts as "you" (WASD or
  arrows, any pad, touch). F1 shows ping / frames ahead / heals.
- Verified: `test/netplay.test.ts` (clients identical to server incl. 400 ms
  laggy player + late joiner); `npm run smoke:fight [-- url]` two bots fight
  12 s — PASS locally and live (60 frames/s, ping ~10 ms from Galvin's PC,
  0 heals); two-tab browser test (same positions on both screens, host Esc
  returns both to the lobby); couch play unchanged.
- Measured traffic: ~5-6 button messages/s per player while fighting hard,
  plus 1 ping/s — inside the free-plan budget below.
- Not verified: two different real PCs/phones over the internet, 8 players at
  once, a phone on mobile data.

Goal: the host presses Start in the lobby and everyone in the room fights in
one shared match, each controlling their own bro from their own PC or phone.

How it works (technical decision, Claude's):
- **Server = referee + clock.** The room's Durable Object runs the real match:
  `step()` at 60 frames/s. Clients send only button *changes*, tagged with
  the frame they meant them for. The server applies each at that frame (or the
  next frame if it arrives late) and broadcasts the confirmed button changes
  every 2 frames. Every 2 s it also sends the full match state; a client whose
  copy differs replaces it ("heal").
- **Clients run the same sim on the confirmed button stream** (deterministic,
  so they match the server), then **predict ahead**: from the last confirmed
  frame they re-simulate to "now" using their own fresh presses and everyone
  else's last known buttons. Your own bro reacts instantly; other bros can
  "snap" a little when a guess was wrong.
- Clients run slightly ahead of the server (half the ping + 2 frames) so their
  presses arrive in time; ping measured every second.
- One shared `advanceFrame()` (step + automatic round reset) in
  `src/net/netplay.ts` is used by server, client and tests.

Rules (product-facing):
- Host picks the arena in the lobby and presses **Start Fight** (2+ players).
- Rounds repeat automatically, like couch play.
- Host presses Esc → match ends for everyone, back to the lobby.
  Anyone else pressing Esc leaves the room. A player who leaves mid-match
  stands still until the match ends.
- Someone who joins during a match watches it, then is in the next one.

Success criteria:
- 2 browsers: host starts; both see the same fight; each moves only their own
  bro; hits, MP, guard, KO and round reset match on both screens.
- Headless test: client copies fed the server's stream end identical to the
  server after a scripted fight (`test/netplay.test.ts`), including late inputs.
- Live smoke test: 2 scripted players fight on brofighters.galvingames.workers.dev and
  the server's sync snapshots never disagree with the clients.
- Free-plan check: input messages only on button change (count logged).
- Couch play, phone touch pad and lobby unchanged.

### Invite links (Galvin 2026-12-07)

Galvin: "allow us to copy a link that contains the room code, so if we paste
it in WhatsApp they can join immediately."
- Link format: `https://brofighters.galvingames.workers.dev/?join=ABCD`.
- Lobby button **Copy Invite Link** (key C). PC: copies the link. Phone: opens
  the phone's share sheet (pick WhatsApp); falls back to copying. If copying
  is blocked, the link is shown on screen to copy by hand.
- Opening the link: goes straight to the room. If the player already has a
  saved name, they join at once; otherwise they see "Join room ABCD" with a
  name box and a Join button (Enter / phone Go also joins).
- After joining, `?join=` is removed from the address bar.

### Story mode online (approved by Galvin 2026-12-08, not built)

Story mode (LEVEL-1-1.md) will be playable in a room: the host picks
**Mode: Versus / Story** in the lobby and everyone in the room (up to 8) plays
the level on the same team. Spec: LEVEL-1-1.md "Online story mode"; build
task: TASKS.md S7. It reuses the phase 2 netcode. Enemies are computed inside
`step()` on the server and on every client, so they add no network messages
and the free-plan budget below is unchanged.

### Phase 3 — reconnect + polish

## Free-plan budget (Cloudflare docs, checked 2026-12-07)

| Free limit | Our usage | Headroom |
|---|---|---|
| 100,000 requests/day (incoming WebSocket messages count 20:1; outgoing free) | 8 players × ~8 button changes/s ≈ 3.2 billed requests/s | ~8 hours of full 8-player play per day |
| 13,000 GB-s/day duration (billed at 128 MB per open room) | 1 room open = 0.125 GB-s per second | ~28 room-hours per day |

- Over any free limit → online play errors until **00:00 UTC = 8am SGT**.
  Fix if it ever bites: Workers Paid plan, US$5/month, removes the hard stop.
- Free limits are **per Cloudflare account** — Bro Fighters has its own account,
  so Jio Kaki usage never eats into this budget.
- If clients sent input every tick (60/s) the same budget would last ~1 hour/day.

## Known follow-ups (not part of this spec)

- Character-select portraits are ~1.5-2.4 MB each (~17 MB of the 28 MB first
  download). Shrinking them would bring first load to ~8 MB.
