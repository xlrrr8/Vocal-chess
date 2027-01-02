# Vocal Chess V5: online multiplayer preview

V4 and production stay unchanged. V5 adds separate online games alongside the four existing accessibility modes. No paid service or new npm dependency is required. The V5 Preview switch is enabled in Wrangler, but the service fails closed until the matching private signing secret is configured.

## Features
- Friendly private rooms with random 16-character code, shareable link, authenticated read-only spectators.
- Quick match by identical time control: Bullet 1, Blitz 3/5, Rapid 10/15, Classical 30 (minutes per side, no increment). Quick matches are rated (single simple Elo pool, starts at 1200; private games and rematches are unrated).
- Server-authoritative clocks, game state, legal moves (full chess.js replay, including repetition), promotions, resignation, draw offer/accept/decline, rematch with swapped colors, up to 25 recent online games, reopen on reload.
- Existing 2D/3D boards and speech-to-move; no engine evaluation, hints, undo or AI coach in online room.

## Configure only the isolated V5 preview

1. Pull/check out `vocal-chess-v5-online`. Run `npm ci`, `npm run typecheck`, `npm run build`, `npm test`, and `npm run test:e2e`.
2. Review and apply `supabase/migrations/004_online_rooms.sql` in the Supabase SQL editor (migrations 001–003 must already be installed). Prefer a disposable test project first. The migration is additive and never edits existing user/AI/game tables. Run `supabase/tests/v5_online_smoke.sql` against that test database; it rolls back all fixture changes, including its temporary secret. Do not use production accounts or skip the smoke test.
3. Generate a high-entropy secret locally using `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. **Never commit, screenshot, paste into chat, or put it in a VITE_ variable.** In the SQL editor on the approved preview database, insert it in the private singleton:
   ```sql
   insert into vc_online_private.config(singleton,signing_secret)
   values(true,'REPLACE_LOCALLY_WITH_GENERATED_SECRET')
   on conflict(singleton) do update set signing_secret=excluded.signing_secret;
   ```
4. In Cloudflare Pages project Settings → Variables and Secrets → **Preview only**, add the **same** value as encrypted `ONLINE_ROOM_SECRET`. The V5 branch already sets `ONLINE_MULTIPLAYER_ENABLED=true` under `[env.preview.vars]` in `wrangler.toml`; the default and production values are `false`. Do not add a dashboard text variable when Wrangler manages variables. Retain the existing Supabase URL/publishable key server bindings. The Vite build must also use the existing `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for verified account login. Do not alter or add keys to Production; do not use service-role keys. Preview environment settings may be shared with V4, but V4 has no online endpoint.
5. Deploy the V5 **branch only** via your established Cloudflare Pages preview workflow. If using the CLI, explicitly specify `--branch=vocal-chess-v5-online`. Confirm Cloudflare bundled Pages Functions, not only static assets. Keep main and V4 untouched.
6. Use two independent browsers/accounts on the V5 URL. Alice creates a private Rapid 10 room and copies its link. Bob signs in, opens it and joins. Move e2–e4 and e7–e5, verify clock/board on both, voice move and mobile view, reload both, make a promotion, test draw/resign/rematch, and create matching Quick Match queues on two accounts. Third verified account with link can watch but never move. Verify an unsigned direct RPC is refused, no authenticated session is rejected, and a wrong-turn move is rejected. Verify timeout and rating after the smoke test. Make sure production AI remains off and V4 still works. Do not announce online play as live until these checks pass.

## Scope and known limits
- This uses short polling (roughly 1.8 seconds while active), not a WebSocket. Clock display interpolates locally; database wall clock controls adjudication, including disconnected time. Bullet is supported but higher latency than dedicated WebSocket chess servers. No clock pause or latency compensation.
- Matchmaking is first waiting player at the same control, not rating-band pairing. Two accounts must be waiting; no bots impersonate players. No chat, tournaments, friends list or sophisticated anti-cheat. Engine/AI controls are not present in the online room, but external engine use cannot be prevented.
- Timeout recognizes the bare-king case; complex FIDE dead-position/timeout scenarios are not fully handled. Threefold repetition and fifty-move draw are automatically adjudicated. Waiting rooms expire after 30 minutes; finished rematches are started on mutual consent.
- Room codes are bearer invitations for signed-in users. Anyone with the code may spectate, and the first non-host who joins a private waiting room takes Black. Do not share the link publicly if you want a specific opponent.
- Cloud free-tier capacity is finite. Monitor Pages requests, Supabase database size and egress. Per-isolate burst defense and a daily room-creation cap are not a hard global provider quota. The online switch can disable the service immediately. No billing changes authorized.
- SQL smoke test and browser E2E need a real PostgreSQL and Chromium respectively; if unavailable locally, run from the deployment machine. Mock browser E2E validates client interaction only, not server transactions.
