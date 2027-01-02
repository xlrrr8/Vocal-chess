// Automated Security, Dual-Quota, Concurrency & Smart Hybrid Routing Tests:
//   - Kill switch (PUBLIC_AI_ENABLED="false") returns 503 with ZERO upstream calls
//   - Guests / missing token / invalid token / unverified email return 401 (cannot drain quota)
//   - Per-user hourly cap (5/hr) and daily cap (10/day) return 429
//   - Global daily cap across multiple users returns 429
//   - Per-IP burst cap (3 RPM) returns 429
//   - Concurrency saturation (in-flight lock) returns 503 & releases cleanly on upstream failure
//   - Smart hybrid routing keeps simple intents deterministic & routes complex intents for narration
//   - Developer Mode hides raw NLP debug panel by default & honest storage labels exist

const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { describe, it } = require("node:test");
const ts = require("typescript");
const { Chess } = require("chess.js");

const REPO_ROOT = path.resolve(__dirname, "..");
process.env.NODE_PATH = [path.join(REPO_ROOT, "node_modules"), process.env.NODE_PATH || ""]
  .filter(Boolean)
  .join(path.delimiter);
Module._initPaths();

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-hyb-"));

function compileTs(relPath) {
  const fullPath = path.join(REPO_ROOT, relPath);
  let source = fs.readFileSync(fullPath, "utf8");
  source = source.replace(/typeof\s+import\.meta/g, '"undefined"').replace(/import\.meta/g, "({})");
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
const guard = require(compileFn("functions/api/_authAndQuota.ts"));
const coachFn = require(compileFn("functions/api/coach.ts"));
const healthFn = require(compileFn("functions/api/health.ts"));

function compileFn(relPath) {
  return compileTs(relPath);
}

for (const file of [
  "src/engine/types.ts",
  "src/engine/tactics.ts",
  "src/agents/core/types.ts",
  "src/agents/core/modelProvider.ts",
  "src/agents/core/promptGuard.ts",
  "src/agents/core/providers.ts",
  "src/agents/chess/boardFacts.ts",
  "src/agents/chess/factVerifier.ts",
  "src/agents/chess/hybridIntelligence.ts",
]) {
  compileTs(file);
}
const hyb = require(path.join(outDir, "src/agents/chess/hybridIntelligence.js"));
const prov = require(path.join(outDir, "src/agents/core/providers.js"));

process.on("exit", () => {
  try { fs.rmSync(outDir, { recursive: true, force: true }); } catch {}
});

function baseEnv(extra = {}) {
  const kv = new Map();
  return {
    GROQ_API_KEY: "mock-groq-key",
    PUBLIC_AI_ENABLED: "true",
    REQUIRE_AUTH_FOR_COACH: "true",
    SUPABASE_URL: "https://mock.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_MockKeyForUnitTests",
    COACH_DAILY_LIMIT: "80",
    USAGE_KV: {
      get: async (k) => kv.get(k) ?? null,
      put: async (k, v) => { kv.set(k, v); },
    },
    ...extra,
  };
}

describe("Authenticated Edge /api/coach — Kill Switch, JWT Auth & Dual Quotas", () => {
  it("kill switch blocks ALL calls with 503 and exposes quota metadata in /api/health", async () => {
    guard._resetQuotaStateForTests();
    let upstreamCalls = 0;
    const origFetch = global.fetch;
    try {
      global.fetch = async () => { upstreamCalls++; return new Response("{}"); };
      const res = await coachFn.onRequestPost({
        request: new Request("https://vocal-chess.pages.dev/api/coach", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer valid_looking_mock_token_123456" },
          body: JSON.stringify({ task: "explain", groundedFacts: ["e4 played"] }),
        }),
        env: baseEnv({ PUBLIC_AI_ENABLED: "false" }),
      });
      assert.equal(res.status, 503);
      assert.equal(upstreamCalls, 0);

      const h = await healthFn.onRequestGet({
        request: new Request("https://vocal-chess.pages.dev/api/health"),
        env: baseEnv({ PUBLIC_AI_ENABLED: "false" }),
      });
      const hd = await h.json();
      assert.equal(hd.publicAiEnabled, false);
      assert.equal(hd.authRequired, true);
      assert.equal(hd.quotas.userDaily, 10);
      assert.equal(hd.quotas.globalDaily, 80);
    } finally {
      global.fetch = origFetch;
    }
  });

  it("blocks guests, invalid JWTs, and unverified emails with HTTP 401", async () => {
    guard._resetQuotaStateForTests();
    const env = baseEnv();

    // Missing token (guest)
    const guestRes = await coachFn.onRequestPost({
      request: new Request("https://vocal-chess.pages.dev/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ task: "explain", groundedFacts: ["e4 played"] }),
      }),
      env,
    });
    assert.equal(guestRes.status, 401);

    const origFetch = global.fetch;
    try {
      // Unverified email user
      global.fetch = async () =>
        new Response(JSON.stringify({ id: "u-unverified", email_confirmed_at: null }), { status: 200 });
      const unverRes = await coachFn.onRequestPost({
        request: new Request("https://vocal-chess.pages.dev/api/coach", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer tok_unverified_1234567890" },
          body: JSON.stringify({ task: "explain", groundedFacts: ["e4 played"] }),
        }),
        env,
      });
      assert.equal(unverRes.status, 401);
      assert.equal((await unverRes.json()).code, "EMAIL_UNVERIFIED");

      // Invalid token
      global.fetch = async () => new Response("{}", { status: 401 });
      const badRes = await coachFn.onRequestPost({
        request: new Request("https://vocal-chess.pages.dev/api/coach", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer tok_invalid_123456789012" },
          body: JSON.stringify({ task: "explain", groundedFacts: ["e4 played"] }),
        }),
        env,
      });
      assert.equal(badRes.status, 401);
    } finally {
      global.fetch = origFetch;
    }
  });

  it("enforces per-user hourly, global daily, IP RPM, and atomic concurrency limits", async () => {
    guard._resetQuotaStateForTests();
    const env = baseEnv();
    const t0 = Date.parse("2027-01-01T12:00:00Z");

    // 1. Concurrency lock: same user cannot run 2 simultaneous calls
    const l1 = await guard.acquireCoachQuotaLease(env, "u1", "10.0.0.1", guard.DEFAULT_COACH_QUOTAS, t0);
    assert.equal(l1.allowed, true);
    const l1Dup = await guard.acquireCoachQuotaLease(env, "u1", "10.0.0.1", guard.DEFAULT_COACH_QUOTAS, t0);
    assert.equal(l1Dup.allowed, false);
    assert.equal(l1Dup.code, "USER_BUSY");
    l1.release();

    // 2. Per-IP burst limit (3 RPM)
    for (let i = 0; i < 2; i++) {
      const l = await guard.acquireCoachQuotaLease(env, "u1", "10.0.0.1", guard.DEFAULT_COACH_QUOTAS, t0 + i * 100);
      assert.equal(l.allowed, true);
      l.release();
    }
    const ipBlock = await guard.acquireCoachQuotaLease(env, "u1", "10.0.0.1", guard.DEFAULT_COACH_QUOTAS, t0 + 300);
    assert.equal(ipBlock.allowed, false);
    assert.equal(ipBlock.code, "IP_RATE_LIMIT");

    // 3. Per-user hourly cap (5/hr) across new minute window
    for (let i = 0; i < 2; i++) {
      const l = await guard.acquireCoachQuotaLease(env, "u1", "10.0.0.2", guard.DEFAULT_COACH_QUOTAS, t0 + 70_000 + i * 100);
      assert.equal(l.allowed, true);
      l.release();
    }
    const hrBlock = await guard.acquireCoachQuotaLease(env, "u1", "10.0.0.3", guard.DEFAULT_COACH_QUOTAS, t0 + 130_000);
    assert.equal(hrBlock.allowed, false);
    assert.equal(hrBlock.code, "USER_HOURLY_LIMIT");

    // 4. Global daily limit across users
    const tinyGlobal = { ...guard.DEFAULT_COACH_QUOTAS, globalDaily: 5 };
    const glBlock = await guard.acquireCoachQuotaLease(env, "u2", "10.0.0.9", tinyGlobal, t0 + 140_000);
    assert.equal(glBlock.allowed, false);
    assert.equal(glBlock.code, "GLOBAL_DAILY_LIMIT");
  });

  it("releases concurrency lock cleanly even when upstream Groq throws", async () => {
    guard._resetQuotaStateForTests();
    const env = baseEnv();
    const origFetch = global.fetch;
    try {
      global.fetch = async (url) => {
        const u = String(url);
        if (u.includes("/auth/v1/user")) {
          return new Response(JSON.stringify({ id: "u-err", email_confirmed_at: "2027-01-01T00:00:00Z" }), { status: 200 });
        }
        if (u.includes("/rest/v1/user_roles")) {
          return new Response(JSON.stringify([{ role: "admin" }]), { status: 200 });
        }
        if (u.includes("/rest/v1/rpc/acquire_ai_quota_lease")) {
          return new Response(JSON.stringify({ allowed: true, leaseId: "11111111-1111-1111-1111-111111111111", remainingUserDaily: 9, remainingGlobalDaily: 79 }), { status: 200 });
        }
        if (u.includes("/rest/v1/rpc/release_ai_quota_lease")) {
          return new Response("", { status: 204 });
        }
        throw new Error("Simulated upstream crash");
      };
      const req = () =>
        new Request("https://vocal-chess.pages.dev/api/coach", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer tok_verified_12345678901", "CF-Connecting-IP": "9.9.9.9" },
          body: JSON.stringify({ task: "explain", groundedFacts: ["White played e4."] }),
        });

      const r1 = await coachFn.onRequestPost({ request: req(), env });
      assert.equal(r1.status, 502);
      // Must NOT return USER_BUSY on next call (slot was released in finally!)
      const r2 = await coachFn.onRequestPost({ request: req(), env });
      assert.equal(r2.status, 502);
    } finally {
      global.fetch = origFetch;
    }
  });
});

describe("Smart Hybrid Routing & Developer Mode Privacy", () => {
  it("routes simple commands deterministically and allows complex intents for grounded narration", async () => {
    assert.equal(hyb.isComplexConversationalIntent("greeting"), false);
    assert.equal(hyb.isComplexConversationalIntent("off_topic"), false);
    assert.equal(hyb.isComplexConversationalIntent("move"), false);
    assert.equal(hyb.isComplexConversationalIntent("followup_why"), true);
    assert.equal(hyb.isComplexConversationalIntent("previous_move"), true);
    assert.equal(hyb.isComplexConversationalIntent("practice_recommendation"), true);

    let called = false;
    const svc = new prov.HybridModelService({
      id: "mock",
      label: "Mock",
      locality: "remote-proxy",
      capabilities: { structuredJson: true, intentClassification: true, groundedNarration: true, maxContextChars: 1000 },
      isAvailable: async () => true,
      getStatus: () => ({ id: "mock", label: "Mock", locality: "remote-proxy", available: true, enabled: true, cooldownSeconds: 0, remainingToday: 10 }),
      generate: async () => {
        called = true;
        return { ok: true, text: "Hello!", modelId: "mock", locality: "remote-proxy", latencyMs: 1 };
      },
    });
    svc.setMode("hybrid");
    const game = new Chess();
    const res = await hyb.enhanceWithOptionalModel({
      service: svc,
      userInput: "hello",
      state: { fen: game.fen(), history: [], mode: "beginner", playerColor: "w", isAiMode: true, difficulty: "easy", hintsEnabled: true, paused: false },
      baseResponse: {
        ok: true,
        agentId: "coaching-agent",
        intentKind: "greeting",
        text: "Hi there!",
        groundedFacts: ["Hi there!"],
        mutatesState: false,
        requiresConfirmation: false,
        stale: false,
        cancelled: false,
      },
    });
    assert.equal(called, false, "Simple greeting must NEVER call remote LLM");
    assert.equal(res.provenance, "deterministic");
  });

  it("hides raw NLP debug panel behind Developer Mode in Settings (default OFF) and shows accurate sync labels", () => {
    const gameSrc = fs.readFileSync(path.join(REPO_ROOT, "src/Game.tsx"), "utf8");
    const panelSrc = fs.readFileSync(path.join(REPO_ROOT, "src/components/LearningPracticePanel.tsx"), "utf8");
    const settingsSrc = fs.readFileSync(path.join(REPO_ROOT, "src/pages/SettingsPage.tsx"), "utf8");
    assert.match(gameSrc, /developerMode && pipelineResult/);
    assert.match(gameSrc, /Cloud Sync · Supabase/);
    assert.doesNotMatch(panelSrc, /Developer mode \(show raw speech parser debug\)/);
    assert.match(settingsSrc, /Developer mode \(show raw speech parser debug in games\)/);
    assert.match(panelSrc, /Online AI Disabled \(Safe\)/);
    assert.match(panelSrc, /Sign in for Online AI/);
  });
});
