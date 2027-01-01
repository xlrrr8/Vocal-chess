// Vocal Chess 3.0 Final Release Verification Tests:
//   - Transactional atomic quota migration (002_atomic_ai_quota.sql) security invariants
//   - ADMIN_ONLY_AI enforcement (403 ADMIN_REQUIRED for non-admin users)
//   - acquireAtomicSupabaseQuotaLease mocked RPC success, 429, fail-closed 503, and owner release
//   - syncEngine cross-user owner isolation (expectedUserId + clearSyncQueueForUser)
//   - PWA raster PNG icons, manifest integrity, SW cache bump & sensitive path exclusion
//   - AppShell, Assistant, History & ConfirmDialog wiring

const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { describe, it } = require("node:test");
const ts = require("typescript");

const REPO_ROOT = path.resolve(__dirname, "..");
process.env.NODE_PATH = [path.join(REPO_ROOT, "node_modules"), process.env.NODE_PATH || ""]
  .filter(Boolean)
  .join(path.delimiter);
Module._initPaths();

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-final-"));
function compileTs(relPath) {
  const fullPath = path.join(REPO_ROOT, relPath);
  const source = fs.readFileSync(fullPath, "utf8");
  const result = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });
  const outPath = path.join(outDir, relPath.replace(/\.ts$/, ".js"));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, result.outputText, "utf8");
  return outPath;
}

compileTs("functions/api/_shared.ts");
const guard = require(compileTs("functions/api/_authAndQuota.ts"));
const healthFn = require(compileTs("functions/api/health.ts"));
const syncEngine = require(compileTs("src/platform/sync/syncEngine.ts"));

process.on("exit", () => {
  try { fs.rmSync(outDir, { recursive: true, force: true }); } catch {}
});

function createMemStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

function mockEnv(extra = {}) {
  return {
    GROQ_API_KEY: "mock-groq-key",
    PUBLIC_AI_ENABLED: "true",
    REQUIRE_AUTH_FOR_COACH: "true",
    ADMIN_ONLY_AI: "true",
    SUPABASE_URL: "https://mock.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_MockKeyForTests",
    COACH_DAILY_LIMIT: "80",
    ...extra,
  };
}

describe("Phase 1 — Atomic Quota SQL & Admin-Only Edge Guard", () => {
  it("002_atomic_ai_quota.sql locks policy server-side, drops parameterized bypass, uses empty search_path, checks email_confirmed_at, and preserves fixed windows", () => {
    const sql = fs.readFileSync(path.join(REPO_ROOT, "supabase/migrations/002_atomic_ai_quota.sql"), "utf8");
    // Immutable server-only policy table
    assert.match(sql, /create table if not exists public\.ai_quota_policy/i);
    assert.match(sql, /id smallint primary key check \(id = 1\)/i);
    assert.match(sql, /revoke all on public\.ai_quota_policy from public, anon, authenticated/i);
    assert.match(sql, /revoke all on public\.ai_quota_buckets from public, anon, authenticated/i);
    assert.match(sql, /revoke all on public\.ai_concurrency_leases from public, anon, authenticated/i);
    // Drops old 6-arg bypass overload & defines ZERO-parameter acquire_ai_quota_lease()
    assert.match(sql, /drop function if exists public\.acquire_ai_quota_lease\(/i);
    assert.match(sql, /create or replace function public\.acquire_ai_quota_lease\(\)/i);
    assert.doesNotMatch(sql, /p_require_admin|p_user_hourly_limit|p_user_daily_limit|p_global_daily_limit|p_max_global_inflight|p_lease_seconds/i);
    // Hardened search_path = '' on all SECURITY DEFINER functions
    const searchPaths = sql.match(/^set search_path = ''\s*$/gim) || [];
    assert.equal(searchPaths.length, 3, "All 3 SECURITY DEFINER functions must set search_path = ''");
    // Email verification + admin check BEFORE advisory lock (checked inside actual function body)
    const fnBody = sql.slice(sql.indexOf("create or replace function public.acquire_ai_quota_lease()"));
    const emailIdx = fnBody.indexOf("email_confirmed_at is not null");
    const adminIdx = fnBody.indexOf("v_policy.require_admin");
    const lockIdx = fnBody.indexOf("pg_advisory_xact_lock");
    assert.ok(emailIdx > 0 && adminIdx > emailIdx && lockIdx > adminIdx, "Auth, email verification, and admin checks must run BEFORE advisory lock");
    // Owner-only lease release & admin-only summary
    assert.match(sql, /where l\.user_id = v_uid and l\.lease_id = p_lease_id/i);
    assert.match(sql, /grant execute on function public\.acquire_ai_quota_lease\(\) to authenticated/i);
    assert.match(sql, /revoke execute on function public\.acquire_ai_quota_lease\(\) from public, anon/i);
    // Prevent invalid pg_catalog qualification of SQL syntax keywords (ERROR 42883)
    const sql003 = fs.readFileSync(path.join(REPO_ROOT, "supabase/migrations/003_fix_quota_greatest.sql"), "utf8");
    for (const [label, text] of [["002", sql], ["003", sql003]]) {
      assert.doesNotMatch(
        text.replace(/--.*$/gm, ""),
        /pg_catalog\.(greatest|least|coalesce)\s*\(/i,
        `${label} must not qualify SQL keyword GREATEST/LEAST/COALESCE with pg_catalog`
      );
    }
    assert.match(sql003, /greatest\(0,\s*v_policy\.user_daily_limit/i);
    assert.match(sql003, /hashtext\('vocal_chess_ai_global_quota'\)::bigint/i);
  });

  it("wrangler.toml locks Production PUBLIC_AI_ENABLED=false and keeps Preview ADMIN_ONLY_AI=true", () => {
    const toml = fs.readFileSync(path.join(REPO_ROOT, "wrangler.toml"), "utf8");
    const prodSection = toml.slice(toml.indexOf("[env.production.vars]"), toml.indexOf("[env.preview.vars]"));
    const previewSection = toml.slice(toml.indexOf("[env.preview.vars]"));
    assert.match(toml, /\[vars\][\s\S]*PUBLIC_AI_ENABLED\s*=\s*"false"/);
    assert.match(prodSection, /PUBLIC_AI_ENABLED\s*=\s*"false"/);
    assert.match(prodSection, /ADMIN_ONLY_AI\s*=\s*"true"/);
    assert.match(previewSection, /ADMIN_ONLY_AI\s*=\s*"true"/);
    assert.match(previewSection, /REQUIRE_AUTH_FOR_COACH\s*=\s*"true"/);
  });

  it("rejects verified non-admin user with 403 ADMIN_REQUIRED when ADMIN_ONLY_AI is enabled", async () => {
    const origFetch = global.fetch;
    try {
      global.fetch = async (url) => {
        const u = String(url);
        if (u.includes("/auth/v1/user")) {
          return new Response(JSON.stringify({ id: "u-regular", email_confirmed_at: "2027-01-01T00:00:00Z" }), { status: 200 });
        }
        if (u.includes("/rest/v1/user_roles")) {
          return new Response(JSON.stringify([{ role: "user" }]), { status: 200 });
        }
        throw new Error(`Unexpected URL: ${u}`);
      };
      const res = await guard.verifySupabaseUser(
        new Request("https://vocal-chess.pages.dev/api/coach", {
          headers: { Authorization: "Bearer tok_regular_user_1234567890" },
        }),
        mockEnv({ ADMIN_ONLY_AI: "true" })
      );
      assert.equal(res.ok, false);
      assert.equal(res.status, 403);
      assert.equal(res.code, "ADMIN_REQUIRED");
    } finally {
      global.fetch = origFetch;
    }
  });

  it("acquireAtomicSupabaseQuotaLease handles RPC success + release, 429, and missing RPC fail-closed 503", async () => {
    guard._resetQuotaStateForTests();
    const origFetch = global.fetch;
    let releasedLeaseId = null;
    let acquireBody = null;
    try {
      // 1. Success & owner release
      global.fetch = async (url, init) => {
        const u = String(url);
        if (u.includes("/rpc/acquire_ai_quota_lease")) {
          acquireBody = init.body;
          return new Response(
            JSON.stringify({ allowed: true, leaseId: "lease-abc-123", remainingUserDaily: 9, remainingGlobalDaily: 79 }),
            { status: 200 }
          );
        }
        if (u.includes("/rpc/release_ai_quota_lease")) {
          releasedLeaseId = JSON.parse(init.body).p_lease_id;
          return new Response("", { status: 204 });
        }
        throw new Error(`Unexpected URL: ${u}`);
      };
      const ok = await guard.acquireAtomicSupabaseQuotaLease(mockEnv(), "tok_admin_1234567890", "1.2.3.4");
      assert.equal(acquireBody, "{}", "Edge proxy must send empty body — zero caller-controlled policy args");
      assert.equal(ok.allowed, true);
      assert.equal(ok.remainingGlobalDaily, 79);
      await ok.release();
      assert.equal(releasedLeaseId, "lease-abc-123");

      // 2. Denied 429
      global.fetch = async () =>
        new Response(JSON.stringify({ allowed: false, status: 429, code: "GLOBAL_DAILY_LIMIT", error: "Cap hit", retryAfter: 600 }), { status: 200 });
      const capped = await guard.acquireAtomicSupabaseQuotaLease(mockEnv(), "tok_admin_1234567890", "1.2.3.5");
      assert.equal(capped.allowed, false);
      assert.equal(capped.status, 429);
      assert.equal(capped.code, "GLOBAL_DAILY_LIMIT");

      // 3. Missing RPC (migration not executed yet) fails closed with 503
      global.fetch = async () => new Response(JSON.stringify({ code: "PGRST202" }), { status: 404 });
      const unmigrated = await guard.acquireAtomicSupabaseQuotaLease(mockEnv(), "tok_admin_1234567890", "1.2.3.6");
      assert.equal(unmigrated.allowed, false);
      assert.equal(unmigrated.status, 503);
    } finally {
      global.fetch = origFetch;
    }
  });

  it("/api/health reports adminOnlyAi and atomicQuotaMode=supabase-rpc", async () => {
    const res = await healthFn.onRequestGet({
      request: new Request("https://vocal-chess.pages.dev/api/health"),
      env: mockEnv({ PUBLIC_AI_ENABLED: "false" }),
    });
    const body = await res.json();
    assert.equal(body.adminOnlyAi, true);
    assert.equal(body.atomicQuotaMode, "supabase-rpc");
    assert.equal(body.publicAiEnabled, false);
  });
});

describe("Phase 3 & 4 — Account Isolation, PWA Assets & UI Wiring", () => {
  it("syncEngine prevents flushing another user's queued items and clears only target owner", async () => {
    const storage = createMemStorage();
    syncEngine.enqueueSyncItem({ id: "a1", userId: "user-A", entity: "learning", payload: { x: 1 }, updatedAt: "2027-01-01T00:00:00Z" }, storage);
    syncEngine.enqueueSyncItem({ id: "b1", userId: "user-B", entity: "learning", payload: { x: 2 }, updatedAt: "2027-01-01T00:00:00Z" }, storage);

    const flushedIds = [];
    const res = await syncEngine.flushSyncQueue(async (item) => {
      flushedIds.push(item.id);
      return true;
    }, storage, "user-A");

    assert.deepEqual(flushedIds, ["a1"]);
    assert.equal(res.synced, 1);
    assert.equal(res.remaining, 1);
    assert.equal(syncEngine.loadSyncQueue(storage)[0].userId, "user-B");

    syncEngine.clearSyncQueueForUser("user-B", storage);
    assert.equal(syncEngine.loadSyncQueue(storage).length, 0);
  });

  it("PWA raster PNG icons exist with valid signatures, manifest references them, and SW precaches release build entry assets", () => {
    for (const file of ["icon-192.png", "icon-512.png", "apple-touch-icon.png"]) {
      const buf = fs.readFileSync(path.join(REPO_ROOT, "public", file));
      assert.ok(buf.length > 5000, `${file} should be a non-trivial PNG`);
      assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${file} must have valid PNG magic bytes`);
    }
    const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "public/manifest.webmanifest"), "utf8"));
    const srcs = manifest.icons.map((i) => i.src);
    assert.ok(srcs.includes("/icon-192.png"));
    assert.ok(srcs.includes("/icon-512.png"));

    const sw = fs.readFileSync(path.join(REPO_ROOT, "public/sw.js"), "utf8");
    assert.match(sw, /const CACHE_NAME = "vocal-chess-v4-static-3"/);
    assert.match(sw, /\/icon-192\.png/);
    assert.match(sw, /p\.startsWith\("\/api\/"\)/);
    assert.match(sw, /p\.startsWith\("\/auth\/"\)/);
    assert.match(sw, /p\.startsWith\("\/rest\/"\)/);
  });

  it("Dashboard uses accessible ConfirmDialog (no window.confirm) and App.tsx mounts /assistant & /history", () => {
    const dash = fs.readFileSync(path.join(REPO_ROOT, "src/pages/DashboardPage.tsx"), "utf8");
    assert.match(dash, /<ConfirmDialog/);
    assert.doesNotMatch(dash, /window\.confirm/);
    assert.match(dash, /Export My Data \(JSON\)/);

    const app = fs.readFileSync(path.join(REPO_ROOT, "src/App.tsx"), "utf8");
    assert.match(app, /path="\/assistant"/);
    assert.match(app, /path="\/history"/);

    // Empty microphone visualizer pill is hidden while idle
    const vc = fs.readFileSync(path.join(REPO_ROOT, "src/VoiceController.tsx"), "utf8");
    const css = fs.readFileSync(path.join(REPO_ROOT, "src/styles.css"), "utf8");
    assert.match(vc, /voice-visualizer-idle/);
    assert.match(css, /\.voice-visualizer-idle\s*\{\s*display:\s*none;/);
  });
});
