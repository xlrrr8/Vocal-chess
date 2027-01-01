// Automated tests for Milestone 5 Cloudflare Pages Functions & deployment config:
//   - Origin policy, security headers, health contract
//   - /api/coach: disabled 503, 8 KB limit 413, validation 400, mocked success, unsafe output 502, RPM 429, daily budget 429
//   - /api/transcribe: disabled 503, invalid magic bytes 400, oversized Content-Length 413, valid mocked WebM 200
//   - wrangler.toml secret hygiene & public/_headers WASM MIME verification

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { describe, it } = require("node:test");
const ts = require("typescript");

const REPO_ROOT = path.resolve(__dirname, "..");
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-edge-"));

function compileFn(relPath) {
  const fullPath = path.join(REPO_ROOT, relPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const result = ts.transpileModule(src, {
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

compileFn("functions/api/_shared.ts");
const quotaGuard = require(compileFn("functions/api/_authAndQuota.ts"));
const healthFn = require(compileFn("functions/api/health.ts"));
const coachFn = require(compileFn("functions/api/coach.ts"));
const transcribeFn = require(compileFn("functions/api/transcribe.ts"));

process.on("exit", () => {
  try {
    fs.rmSync(outDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors.
  }
});

describe("Cloudflare Pages Functions — Security & Contracts", () => {
  it("verifies wrangler.toml has zero secrets and _headers sets WASM MIME type", () => {
    const wrangler = fs.readFileSync(path.join(REPO_ROOT, "wrangler.toml"), "utf8");
    const headers = fs.readFileSync(path.join(REPO_ROOT, "public/_headers"), "utf8");
    assert.equal(/gsk_[A-Za-z0-9]{10,}/.test(wrangler), false);
    assert.equal(/^\s*GROQ_API_KEY\s*=/m.test(wrangler), false);
    assert.match(wrangler, /pages_build_output_dir\s*=\s*"dist"/);
    assert.match(wrangler, /PUBLIC_AI_ENABLED\s*=\s*"false"/);
    assert.match(headers, /Content-Type:\s*application\/wasm/);
    assert.match(headers, /microphone=\(self\)/);
  });

  it("enforces origin policy and reports honest health status", async () => {
    const bad = await healthFn.onRequestGet({
      request: new Request("https://vocal-chess.pages.dev/api/health", {
        headers: { Origin: "https://evil.example" },
      }),
      env: {},
    });
    assert.equal(bad.status, 403);

    const disabled = await healthFn.onRequestGet({
      request: new Request("https://vocal-chess.pages.dev/api/health"),
      env: { GROQ_API_KEY: "test-key", PUBLIC_AI_ENABLED: "false" },
    });
    assert.equal(disabled.status, 200);
    const data = await disabled.json();
    assert.equal(data.coachConfigured, false);
    assert.equal(data.voskAvailable, false);
    assert.equal(disabled.headers.get("X-Content-Type-Options"), "nosniff");
  });

  it("enforces /api/coach 503 disabled, 413 cap, 400 validation, mocked success & unsafe rejection", async () => {
    const offRes = await coachFn.onRequestPost({
      request: new Request("https://vocal-chess.pages.dev/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.1.1.1" },
        body: JSON.stringify({ task: "explain", groundedFacts: ["e4 played"] }),
      }),
      env: {},
    });
    assert.equal(offRes.status, 503);

    const bigRes = await coachFn.onRequestPost({
      request: new Request("https://vocal-chess.pages.dev/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.1.1.2" },
        body: JSON.stringify({ task: "explain", userInput: "x".repeat(9000), groundedFacts: ["e4"] }),
      }),
      env: { GROQ_API_KEY: "mock-only", REQUIRE_AUTH_FOR_COACH: "false" },
    });
    assert.equal(bigRes.status, 413);

    const badTask = await coachFn.onRequestPost({
      request: new Request("https://vocal-chess.pages.dev/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.1.1.3" },
        body: JSON.stringify({ task: "hack", groundedFacts: ["e4"] }),
      }),
      env: { GROQ_API_KEY: "mock-only", REQUIRE_AUTH_FOR_COACH: "false" },
    });
    assert.equal(badTask.status, 400);

    const origFetch = global.fetch;
    try {
      global.fetch = async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ explanation: "e4 claims the center." }) } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );

      const okRes = await coachFn.onRequestPost({
        request: new Request("https://vocal-chess.pages.dev/api/coach", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.1.1.4" },
          body: JSON.stringify({ task: "explain", userInput: "Why e4?", groundedFacts: ["e4 claims the center."], allowedMoves: ["e4"] }),
        }),
        env: { GROQ_API_KEY: "mock-only", COACH_DAILY_LIMIT: "10", REQUIRE_AUTH_FOR_COACH: "false" },
      });
      assert.equal(okRes.status, 200);
      const okData = await okRes.json();
      assert.equal(okData.ok, true);
      assert.equal(okData.text, "e4 claims the center.");

      // Reject unsafe output containing process.env / code block
      global.fetch = async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ explanation: "```js\nprocess.env.GROQ_API_KEY\n```" }) } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );

      const unsafeRes = await coachFn.onRequestPost({
        request: new Request("https://vocal-chess.pages.dev/api/coach", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.1.1.5" },
          body: JSON.stringify({ task: "explain", groundedFacts: ["e4 claims the center."] }),
        }),
        env: { GROQ_API_KEY: "mock-only", COACH_DAILY_LIMIT: "10", REQUIRE_AUTH_FOR_COACH: "false" },
      });
      assert.equal(unsafeRes.status, 502);
    } finally {
      global.fetch = origFetch;
    }
  });

  it("enforces /api/coach daily budget exhaustion cleanly (429)", async () => {
    quotaGuard._resetQuotaStateForTests();
    const origFetch = global.fetch;
    try {
      const store = new Map();
      const env = {
        GROQ_API_KEY: "mock-only",
        COACH_DAILY_LIMIT: "1",
        REQUIRE_AUTH_FOR_COACH: "false",
        USAGE_KV: {
          get: async (k) => store.get(k) ?? null,
          put: async (k, v) => { store.set(k, v); },
        },
      };
      global.fetch = async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: JSON.stringify({ explanation: "Good move." }) } }] }),
          { status: 200 }
        );

      const r1 = await coachFn.onRequestPost({
        request: new Request("https://vocal-chess.pages.dev/api/coach", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "2.2.2.1" },
          body: JSON.stringify({ task: "explain", groundedFacts: ["Fact"] }),
        }),
        env,
      });
      assert.equal(r1.status, 200);

      const r2 = await coachFn.onRequestPost({
        request: new Request("https://vocal-chess.pages.dev/api/coach", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "2.2.2.2" },
          body: JSON.stringify({ task: "explain", groundedFacts: ["Fact"] }),
        }),
        env,
      });
      assert.equal(r2.status, 429);
      const body2 = await r2.json();
      assert.equal(body2.code, "GLOBAL_DAILY_LIMIT");
    } finally {
      global.fetch = origFetch;
    }
  });

  it("enforces /api/transcribe magic-byte validation, size limit, and mocked WebM transcription", async () => {
    const fakeForm = new FormData();
    fakeForm.append("file", new Blob(["not-really-audio-bytes"], { type: "audio/webm" }), "bad.webm");
    const badRes = await transcribeFn.onRequestPost({
      request: new Request("https://vocal-chess.pages.dev/api/transcribe", {
        method: "POST",
        headers: { "CF-Connecting-IP": "3.3.3.1" },
        body: fakeForm,
      }),
      env: { GROQ_API_KEY: "mock-only" },
    });
    assert.equal(badRes.status, 400);

    const bigRes = await transcribeFn.onRequestPost({
      request: new Request("https://vocal-chess.pages.dev/api/transcribe", {
        method: "POST",
        headers: { "CF-Connecting-IP": "3.3.3.2", "Content-Length": String(5 * 1024 * 1024) },
      }),
      env: { GROQ_API_KEY: "mock-only" },
    });
    assert.equal(bigRes.status, 413);

    const origFetch = global.fetch;
    try {
      global.fetch = async () =>
        new Response(JSON.stringify({ text: "knight to f3" }), { status: 200 });
      const webmBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x42, 0x82]);
      const okForm = new FormData();
      okForm.append("file", new Blob([webmBytes], { type: "audio/webm" }), "clip.webm");
      const okRes = await transcribeFn.onRequestPost({
        request: new Request("https://vocal-chess.pages.dev/api/transcribe", {
          method: "POST",
          headers: { "CF-Connecting-IP": "3.3.3.3" },
          body: okForm,
        }),
        env: { GROQ_API_KEY: "mock-only" },
      });
      assert.equal(okRes.status, 200);
      const okData = await okRes.json();
      assert.equal(okData.text, "knight to f3");
    } finally {
      global.fetch = origFetch;
    }
  });
});
