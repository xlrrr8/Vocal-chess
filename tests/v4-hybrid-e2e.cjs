// Vocal Chess 4.0 — Hybrid Model Integration, Persisted AI Mode, Unknown-Intent Routing
// & Sanitized Upstream Diagnostics Regression Suite.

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

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-v46-"));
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

const files = [
  "src/gameModes.ts",
  "src/engine/types.ts",
  "src/engine/uciParser.ts",
  "src/engine/tactics.ts",
  "src/engine/agentInterfaces.ts",
  "src/nlp.ts",
  "src/audioVad.ts",
  "src/chess/relationalNlp.ts",
  "src/ChessEngine.ts",
  "src/beginnerCoach.ts",
  "src/handsFreeCommands.ts",
  "src/voiceAssistance.ts",
  "src/learning/learningProfile.ts",
  "src/platform/preferences/preferencesStore.ts",
  "src/agents/core/types.ts",
  "src/agents/core/modelProvider.ts",
  "src/agents/core/promptGuard.ts",
  "src/agents/core/providers.ts",
  "src/agents/core/memory.ts",
  "src/agents/core/registry.ts",
  "src/agents/core/orchestrator.ts",
  "src/agents/chess/types.ts",
  "src/agents/chess/chessTools.ts",
  "src/agents/chess/boardFacts.ts",
  "src/agents/chess/factVerifier.ts",
  "src/agents/chess/hybridIntelligence.ts",
  "src/agents/chess/semanticClassifier.ts",
  "src/agents/chess/intentRouter.ts",
  "src/agents/chess/agents.ts",
  "src/agents/chess/createChessOrchestrator.ts",
  "src/agents/chess/conversationService.ts",
];
for (const f of files) compileTs(f);

const { loadPreferences, savePreferences, createDefaultPreferences } = require(
  path.join(outDir, "src/platform/preferences/preferencesStore.js")
);
const { HybridModelService, RemoteProxyModelProvider } = require(
  path.join(outDir, "src/agents/core/providers.js")
);
const { ChessConversationService } = require(
  path.join(outDir, "src/agents/chess/conversationService.js")
);

process.on("exit", () => {
  try { fs.rmSync(outDir, { recursive: true, force: true }); } catch {}
});

function makeSnap(pgn = "1. e4 e5 2. Nf3 Nc6") {
  const g = new Chess();
  g.loadPgn(pgn, { strict: false });
  return {
    fen: g.fen(),
    history: g.history({ verbose: true }),
    mode: "beginner",
    playerColor: "w",
    isAiMode: true,
    difficulty: "easy",
    hintsEnabled: true,
    paused: false,
  };
}

describe("Vocal Chess 4.0 — Hybrid Model Fixes, Persistence & Diagnostics", () => {
  it("persists aiMode across reloads & accounts in preferencesStore", () => {
    const store = new Map();
    const fakeStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    };
    assert.equal(createDefaultPreferences().aiMode, "offline");
    const saved = savePreferences({ ...createDefaultPreferences(), aiMode: "hybrid" }, "admin-123", fakeStorage);
    assert.equal(saved.aiMode, "hybrid");
    const reloaded = loadPreferences("admin-123", fakeStorage);
    assert.equal(reloaded.aiMode, "hybrid");
  });

  it("routes unrecognized ('unknown') conversational questions to the authorized model with live board facts & never mutates", async () => {
    let seenRequest = null;
    const mockModel = {
      id: "mock-groq",
      label: "Mock Groq",
      locality: "remote-proxy",
      capabilities: { structuredJson: true, intentClassification: true, groundedNarration: true, maxContextChars: 2000 },
      isAvailable: async () => true,
      getStatus: () => ({
        id: "mock-groq",
        label: "Mock Groq",
        locality: "remote-proxy",
        available: true,
        enabled: true,
        cooldownSeconds: 0,
        remainingToday: 79,
        lastOutcome: "ok",
        lastModelId: "openai/gpt-oss-20b",
      }),
      generate: async (req) => {
        seenRequest = req;
        return {
          ok: true,
          text: "Even with equal material, watch Black's active knight on c6 and keep developing safely before castling.",
          modelId: "openai/gpt-oss-20b",
          locality: "remote-proxy",
          latencyMs: 320,
        };
      },
    };

    const hybrid = new HybridModelService(mockModel);
    hybrid.setMode("hybrid");
    const svc = new ChessConversationService(() => null, {}, hybrid);
    const snap = makeSnap();

    const reply = await svc.ask(
      "Can you tell me why this position feels dangerous even though material is equal?",
      snap
    );
    assert.ok(seenRequest, "Expected authorized model to be called for unknown chess question");
    assert.ok(seenRequest.groundedFacts.some((f) => /Turn:\s*White|Side to move:\s*White/.test(f)));
    assert.equal(reply.mutatesState, false);
    assert.equal(reply.provenance, "model-grounded");
    assert.equal(reply.modelId, "openai/gpt-oss-20b");
    assert.match(reply.text, /equal material/i);
  });

  it("surfaces sanitized HTTP & Groq upstream error diagnostics on RemoteProxyModelProvider failure", async () => {
    const origFetch = global.fetch;
    global.fetch = async () =>
      new Response(
        JSON.stringify({
          error: "AI coach request failed.",
          code: "UPSTREAM_ERROR",
          upstreamStatus: 400,
          upstreamCode: "json_validate_failed",
        }),
        { status: 502, headers: { "Content-Type": "application/json" } }
      );
    try {
      const provider = new RemoteProxyModelProvider("/api/coach");
      const res = await provider.generate({
        task: "explain",
        systemPrompt: "sys",
        userPrompt: "Why e4?",
        groundedFacts: ["White played e4."],
      });
      assert.equal(res.ok, false);
      const status = provider.getStatus();
      assert.equal(status.lastOutcome, "error");
      assert.equal(status.lastHttpStatus, 502);
      assert.equal(status.lastErrorCode, "UPSTREAM_ERROR");
      assert.match(status.lastError || "", /json_validate_failed/);
      assert.match(status.lastError || "", /Groq 400/);
    } finally {
      global.fetch = origFetch;
    }
  });

  it("configures reasoning_effort='low', max_completion_tokens, json fallback retry & sanitized diagnostics in both proxies", () => {
    const cfSrc = fs.readFileSync(path.join(REPO_ROOT, "functions/api/coach.ts"), "utf8");
    const exSrc = fs.readFileSync(path.join(REPO_ROOT, "api/server.cjs"), "utf8");
    assert.match(cfSrc, /reasoning_effort:\s*"low"/);
    assert.match(cfSrc, /max_completion_tokens/);
    assert.match(cfSrc, /upstreamStatus/);
    assert.match(cfSrc, /upstreamCode/);
    assert.match(exSrc, /reasoning_effort:\s*"low"/);
    assert.match(exSrc, /max_completion_tokens/);
    assert.match(exSrc, /upstreamStatus/);
  });
});
