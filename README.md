# Vocal Chess

**Voice-first, accessibility-focused chess with agentic AI coaching and online multiplayer.**

[**Live V5 demo**](https://vocal-chess-v5-online.vocal-chess.pages.dev/) · [Play online](https://vocal-chess-v5-online.vocal-chess.pages.dev/#/online) · [V5 deployment guide](docs/V5_ONLINE_DEPLOYMENT.md)

![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black) ![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white) ![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E?logo=supabase&logoColor=white) ![Cloudflare](https://img.shields.io/badge/Cloudflare-Pages-F38020?logo=cloudflare&logoColor=white)

## About the project

Vocal Chess started as a B.Tech CSE (AI & ML) project to make chess more accessible through speech interaction. V5 combines hands-free play, interactive 2D/3D boards, a tool-grounded chess coach, personalized practice and online games with friends. It is a portfolio-scale application designed to work within free-tier infrastructure, rather than a commercial chess service.

## Try it

1. Open the [live demo](https://vocal-chess-v5-online.vocal-chess.pages.dev/).
2. Choose **Play Modes** and try Beginner, Normal, Visually Impaired or Physically Disabled mode. Guest play works without cloud sign-in.
3. Enable your microphone when prompted and try ordinary move phrases such as **“knight to f3”**, **“can you play pawn to e4?”**, or board coordinates.
4. Open **Online Play**, sign in with a verified cloud account, choose a time control, and create a private room or find an opponent. Share the invitation link with another signed-in player.

> Online play requires two verified accounts; public matchmaking also requires a second player waiting at the same time control. The online AI phrasing option is restricted to authorized admins on the V5 preview; ordinary users can still use deterministic coaching.

## Core features

| Area | Implementation |
|---|---|
| Accessibility | Visually Impaired (spoken narration / keyboard), Physically Disabled (hands-free controls), Beginner (coaching and hints), Normal |
| Chess experience | Stockfish 19 WASM, legal move validation with chess.js, PGN study and export, promotion, history, 2D/3D switching, fitted fullscreen boards |
| Voice | Browser speech recognition, optional local Vosk, optional server-side speech proxy, speech synthesis and legal-move-constrained command interpretation |
| Agentic AI | Reusable orchestration, gameplay/analysis/coaching/accessibility agents, grounded chess tools, bounded memory, fact checks and deterministic fallback |
| Learning | Learning profiles, mistakes and practice suggestions, account dashboards and history |
| Online multiplayer | Private invitation rooms, quick match, synchronized authoritative clocks, reconnect, spectators, draw/resign/rematch and ratings for quick matches |
| Time controls | Bullet 1 min, Blitz 3/5 min, Rapid 10/15 min, Classical 30 min (per side; no increment) |
| UI | Global chess studio themes, customizable pieces and boards, responsive layouts, installable PWA |
| Accounts | Supabase Auth, role-based permissions, RLS-protected data and offline-first local fallback |

## Application screenshots

These are real captures from the V4 interface retained in the repository; open V5 for the current online lobby and wallpaper designs.

| Home and 3D board | Mobile 3D board |
|---|---|
| ![Vocal Chess home](docs/screenshots/v4-final-qa/home-laptop-1280.png) | ![Vocal Chess mobile](docs/screenshots/v4-3d/8-3d-mobile-390.png) |

| AI assistant | Fullscreen chess |
|---|---|
| ![AI assistant](docs/screenshots/v4-final-qa/assistant-light-1440.png) | ![Fullscreen 3D game](docs/screenshots/v4-nlu-fs/2-fullscreen-desktop-3d-1440.png) |

## Architecture

```mermaid
flowchart LR
    U[Voice / keyboard / touch] --> UI[React + TypeScript]
    UI --> NLP[Voice and intent routing]
    NLP --> Rules[chess.js legal rules]
    UI --> Board[2D / Three.js 3D board]
    UI --> Engine[Stockfish WASM worker]
    Rules --> Agents[Chess agent orchestrator]
    Engine --> Agents
    Agents --> Coach[Verified facts and coaching]
    Agents -. Admin-only AI phrasing .-> Edge[Cloudflare Pages Functions]
    UI --> Edge
    Edge --> Auth[Supabase Auth]
    Edge --> DB[Signed online RPC / PostgreSQL]
    Auth --> DB
    DB --> UI
```

**Technical design decisions**

- Local chess rules and engine analysis stay independent of generative AI. The coaching model cannot execute moves; board claims are checked, and failures fall back to deterministic guidance.
- Online moves are replayed and validated on the server. PostgreSQL transactions, revisions and server-side clocks protect shared game state against stale or conflicting moves.
- The multiplayer RPC checks verified identity and a server-only HMAC signature. Direct clients cannot read the private signing secret or update game tables. AI quota controls and admin-only access prevent exposing cloud model credentials.
- The frontend retains an offline play path and uses short polling with interpolated clocks for online games. No paid services are required for the intended small-group demonstration.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite, React Router |
| 3D | Three.js, React Three Fiber, Drei |
| Rules and analysis | chess.js, Stockfish 19.0.2 WASM, Web Workers |
| Voice | Browser Web Speech, optional Python Vosk and Groq proxy |
| Backend | Cloudflare Pages Functions, Express 5 (local development) |
| Data and auth | Supabase Auth, PostgreSQL, RLS, signed RPCs |
| Testing | Node test suites, Playwright Chromium, SQL transaction smoke test |

## Run locally

Requires Node.js 20+ and npm.

```bash
git clone --branch vocal-chess-v5-online https://github.com/xlrrr8/Vocal-chess.git
cd Vocal-chess
npm ci
npm start
```

Open `http://localhost:5173`. The local Vosk service is optional; see [deployment and configuration](DEPLOYMENT_GUIDE.md). Copy `.env.example` to `.env` only if you need optional cloud features. Never commit credentials or expose server-only secrets through a `VITE_` variable.

For cloud multiplayer setup, follow [V5 online deployment](docs/V5_ONLINE_DEPLOYMENT.md), including the additive database migration and preview-only signing secret. Multiplayer is disabled by default outside the V5 preview.

## Verification and limitations

| Check | Latest V5 verification |
|---|---|
| TypeScript and production build | Passed |
| Node test suites | 24 suites passed |
| Multiplayer unit tests | 9/9 passed |
| Chromium Playwright | 14/14 passed, including simulated two-client multiplayer |
| Supabase smoke test | Passed for private rooms, joining, moves, reconnect, draws, rematch, quick match, timeout and Elo; fixtures rolled back |
| Deployed Preview API | Live; anonymous online requests rejected |

The remaining release check is an authenticated match between two real devices/accounts on the live V5 preview. The automated browser test simulates the online API; it is not proof of a real internet match. Short polling (~1.8 seconds while active) can introduce delay in fast Bullet games. Complex timeout dead-position cases and external-engine anti-cheat are outside the current scope. Microphone reliability depends on the device/browser; screen-reader and formal accessibility conformance still need real assistive-technology audits. See [V5 known limitations](docs/V5_ONLINE_DEPLOYMENT.md).

```bash
npm run typecheck
npm run build
npm test
npx playwright install chromium
npm run test:e2e
```

## Demonstration for recruiters

- Show two or three natural spoken move phrases, keyboard play and 2D/3D board switching.
- Ask the coach for an explanation of a position, then a follow-up, and show the separation of verified board facts from AI guidance.
- Open a private room on a second verified account and demonstrate shared board state and clock continuity.
- Explain the server validation, signed database RPC, account security, bounded agent orchestration and repeatable tests.

## Documentation

- [V5 multiplayer deployment and smoke test](docs/V5_ONLINE_DEPLOYMENT.md)
- [V4 3D and voice engineering report](docs/V4_3D_AND_VOICE_REPORT.md)
- [V3 architecture reference](V3_ARCHITECTURE.md)
- [Reusable architecture for the learning and career ecosystem](CAREER_ECOSYSTEM_REUSE.md)
- [Third-party licenses and notices](THIRD_PARTY_NOTICES.md)

---

**Project scope:** friends, interviewers, recruiter demonstrations and accessibility testing. Developed with free-tier services; reported expenditure to date: ₹0. No claim of commercial-scale capacity or certified accessibility compliance.
