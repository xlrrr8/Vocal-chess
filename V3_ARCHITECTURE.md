# Vocal Chess 3.0 — Architecture & Reusable Ecosystem Blueprint

**Branch:** `vocal-chess-v3`  
**Constraint:** **₹0 / $0 expenditure**, zero billing activation, preserving all 87 passing tests and keeping the live Vocal Chess 2.0 release (`https://vocal-chess.pages.dev`) operational.

---

## 1. Free-Tier Backend Evaluation: Supabase Auth + PostgreSQL

Verified against current official Supabase documentation:

| Dimension | Supabase Free Plan | Impact on Vocal Chess 3.0 |
|---|---|---|
| Credit card required? | **No** | Safe for zero-expenditure development |
| Active projects | `2` per organization | Fits 1 Vocal Chess + 1 Career Ecosystem dev project |
| PostgreSQL database | `500 MB` per project | Easily holds tens of thousands of chess PGNs & learning profiles |
| Auth MAUs | `50,000` MAUs/month | Covers email/password, verification, password reset & Google OAuth |
| File storage / egress | `1 GB` storage / `5 GB` egress | More than sufficient (Stockfish WASM served from Cloudflare CDN) |
| Edge Functions | `500,000` invocations/month | Optional; Cloudflare Pages Functions remain available |
| **Inactivity pausing** | **Auto-pauses after 7 days** with zero DB traffic | Unacceptable for sole gameplay dependency — **offline-first Guest + Local mode MUST stay primary** |
| Automated backups | **None** on Free plan | Users can always export PGNs & JSON learning data locally |
| Paid upgrade path | Pro `$25/mo` (NOT activated) | Do not upgrade without separate explicit approval |

---

## 2. Layered Modular Architecture

```mermaid
flowchart TB
    UI["React 18 Routes\n(/, /modes, /game/:mode, /auth, /dashboard, /admin)"] --> Auth["AuthContext + ProtectedRoute + RBAC\n(src/platform/auth/)"]
    UI --> PWA["PWA Shell\n(manifest.webmanifest + public/sw.js)"]

    subgraph Platform["Reusable Platform Core (Zero Chess Coupling -> Career Ecosystem)"]
        direction LR
        AuthCore["AccountProvider\n(Supabase REST | Local WebCrypto | Guest)"]
        Sync["Offline Sync Queue + Migration\n(src/platform/sync/)"]
        Mem["Account AI Memory\n(src/platform/memory/)"]
        Tel["Privacy-Minimized Telemetry\n(src/platform/admin/telemetry.ts)"]
        Agents["Agent Orchestrator & Prompt Guard\n(src/agents/core/)"]
    end

    Auth --> AuthCore
    UI --> Sync
    UI --> Mem
    UI --> Tel
    UI --> Agents

    AuthCore -- "VITE_SUPABASE_URL + ANON KEY ONLY\n(Never service_role!)" --> Supa["Supabase Free Tier\n(GoTrue Auth + Postgres + RLS)"]
    AuthCore -. "Default when unconfigured / offline" .-> Local["Browser localStorage\n(PBKDF2-hashed local demo auth)"]
    Agents --> Chess["Stockfish 19.0.2 WASM + chess.js\n+ 7 Read-Only Grounded Tools"]
```

---

## 3. Role-Based Access Control (RBAC)

| Role | Scope | Permissions |
|---|---|---|
| `guest` | Anonymous local play | Play all 4 modes, voice, Stockfish WASM, local save/PGN, local practice (`play:game`, `use:coach`) |
| `user` | Registered owner | All guest permissions + dashboard, cross-session AI memory, guest-to-account migration, profile/settings sync (`read:own_data`, `write:own_data`) |
| `coach` | Mentor/instructor (future) | All user permissions + curriculum authoring (`author:exercises`) |
| `admin` | Operator | Aggregate service health, anonymized usage counters, safe role management (`read:admin_stats`, `manage:roles`). Never exposes passwords, tokens, or private PGNs unnecessarily. |

---

## 4. Security & Privacy Rules

1. **Zero `service_role` keys in frontend:** `supabaseRestClient.ts` only accepts the public `anon`/`publishable` key and validates that no privileged key flag enters browser config.
2. **Row Level Security (RLS) on every PostgreSQL table:** Ownership strictly enforced via `auth.uid() = user_id`.
3. **Never store plaintext passwords locally:** Local fallback auth uses Web Crypto `PBKDF2-SHA256` (`100,000` iterations, random 16-byte salt) when `crypto.subtle` is available.
4. **Never cache sensitive auth responses in the Service Worker:** `public/sw.js` explicitly bypasses `/api/*`, `/auth/v1/*`, `/rest/v1/*`, and any request carrying an `Authorization` header.
5. **No fabricated stats:** Dashboard, roadmap, and admin metrics display **exact recorded counts** or honest empty states.
6. **Public AI quota protection preserved:** `PUBLIC_AI_ENABLED` remains `"false"` on Cloudflare Pages Option A unless separately approved.

---

## 5. Guest-to-Registered-User Migration Flow

1. When a guest plays games or completes exercises, data lives in `localStorage` (`vocal-chess.saved-game.v1` and `vocal-chess.learning-profile.v1`).
2. Upon signing in / registering, `migrationService.ts` checks if unmigrated guest data exists and offers a **safe, idempotent migration** (deduplicated by exercise ID and mistake ID, never doubling counts on retry).
3. In Supabase mode, migrated rows upsert under `auth.uid()` protected by RLS. In Local Account mode, they merge cleanly under the account's scoped storage key.
4. Original guest keys are cleared only after confirmed successful migration (or preserved if the user cancels).

---

## 6. Reusable Components for Career Ecosystem

| Vocal Chess 3.0 Module | Career Ecosystem Reuse |
|---|---|
| `src/platform/auth/types.ts`, `supabaseRestClient.ts`, `localAccountStore.ts`, `AuthContext.tsx` | Drop-in Auth + RBAC + Google OAuth + Guest-mode foundation |
| `src/platform/sync/migrationService.ts` & `syncEngine.ts` | Offline-first sync queue & anonymous-to-registered data migration |
| `src/platform/memory/accountMemory.ts` | Cross-session learner AI memory fed as minimized facts into agents |
| `src/platform/admin/telemetry.ts` | Privacy-safe client error & health monitoring |
| `src/components/ProtectedRoute.tsx` & dashboard card primitives | Reusable role-gated routes & responsive dark-glass dashboard layout |
| `supabase/migrations/001_vocal_chess_v3.sql` | Reference RLS, RBAC, profile trigger & audit table template |
| `public/sw.js` & `public/manifest.webmanifest` | Safe auth-excluding PWA template |
