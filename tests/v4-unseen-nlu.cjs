// Vocal Chess 4.0 — Unseen Natural-Language & Unified Conversation Service Suite
// Tests all 4 independent live-review failures + brand-new unseen questions.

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

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-v45-"));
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

const { ChessConversationService, READ_ONLY_QUERY_INTENTS } = require(
  path.join(outDir, "src/agents/chess/conversationService.js")
);

process.on("exit", () => {
  try { fs.rmSync(outDir, { recursive: true, force: true }); } catch {}
});

function makeSnap(pgn, mode = "beginner") {
  const g = new Chess();
  if (pgn) g.loadPgn(pgn, { strict: false });
  return {
    fen: g.fen(),
    history: g.history({ verbose: true }),
    mode,
    playerColor: "w",
    isAiMode: true,
    difficulty: "easy",
    hintsEnabled: true,
    paused: false,
  };
}

describe("Vocal Chess 4.0 — Shared ConversationService & Unseen NLU Failures", () => {
  it("handles material-vs-king-safety tradeoff without dumping generic piece values", async () => {
    const svc = new ChessConversationService(() => null);
    const snap = makeSnap("1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5");
    const q = "If I grab a free pawn but my opponent gets to attack my king, how do I decide whether the trade is worth it?";
    const res = await svc.ask(q, snap);
    assert.equal(res.ok, true);
    assert.equal(res.mutatesState, false);
    assert.equal(res.provenance, "rule-based-semantic");
    assert.doesNotMatch(res.text, /Pawn = 1, Knight = 3, Bishop = 3/);
    assert.match(res.text, /forcing checks|mating threats|file or diagonal|tempos|castle/i);
    console.log("OBSERVED_Q1=" + res.text);

    // Follow-up simplification must genuinely shorten & differ from original
    const simpler = await svc.ask("Explain that more simply", snap);
    assert.equal(simpler.intentKind, "followup_simpler");
    assert.notEqual(simpler.text.trim(), res.text.trim());
    assert.ok(simpler.text.length < res.text.length, `Expected shorter reply (${simpler.text.length} vs ${res.text.length})`);
    console.log("OBSERVED_Q1_SIMPLE=" + simpler.text);
  });

  it("answers Beginner-mode candidate-choice question via shared service without mutating board", async () => {
    const svc = new ChessConversationService(() => null);
    const start = makeSnap();
    const q = "I can push the pawn in front of my king two squares or develop a knight. Which is better here, and why?";
    assert.equal(READ_ONLY_QUERY_INTENTS.has("semantic_question"), true);
    assert.equal(svc.isReadOnlyQuery(q, start), true);

    const res = await svc.ask(q, start);
    assert.equal(res.ok, true);
    assert.equal(res.mutatesState, false);
    assert.equal(res.intentKind, "semantic_question");
    assert.match(res.text, /e4/);
    assert.match(res.text, /N[fc]3/);
    assert.match(res.text, /Comparing/i);
    console.log("OBSERVED_Q2=" + res.text);

    const simpler = await svc.ask("Explain that more simply", start);
    assert.notEqual(simpler.text.trim(), res.text.trim());
    assert.ok(simpler.text.length < res.text.length);
    console.log("OBSERVED_Q2_SIMPLE=" + simpler.text);
  });

  it("handles brand-new unseen questions safely and distinguishes executable moves", async () => {
    const svc = new ChessConversationService(() => null);
    const snap = makeSnap("1. e4 e5 2. Nf3 Nc6");

    const unseen = [
      "Wait, what happens if I sacrifice my knight just to open files near the enemy king?",
      "Between trading queens or keeping them on the board when my king is unsafe, what's the safer habit?",
      "Can you tell me why this position feels dangerous even though material is equal?",
      "I'm confused — explain what I should do next",
    ];
    for (const u of unseen) {
      const r = await svc.ask(u, snap);
      assert.equal(r.mutatesState, false, `Read-only question must never mutate: ${u}`);
      assert.ok(r.text.length > 30, `Expected meaningful reply for: ${u}`);
      console.log(`UNSEEN[${r.provenance}]="${u}" => ${r.text.slice(0, 140)}...`);
    }

    // Actual move stays executable
    const moveRes = await svc.ask("Move my knight to c3", snap);
    assert.equal(moveRes.intentKind, "move");
    assert.equal(moveRes.mutatesState, true);
    assert.equal(moveRes.data.parsedMove.san, "Nc3");
  });

  it("hides empty Coach tab in Normal mode and wires shared service in Game & Assistant", () => {
    const gameSrc = fs.readFileSync(path.join(REPO_ROOT, "src/Game.tsx"), "utf8");
    const hookSrc = fs.readFileSync(path.join(REPO_ROOT, "src/hooks/useChessAgents.ts"), "utf8");
    const assistantSrc = fs.readFileSync(path.join(REPO_ROOT, "src/pages/AssistantPage.tsx"), "utf8");

    assert.match(hookSrc, /new ChessConversationService/);
    assert.match(assistantSrc, /new ChessConversationService/);
    assert.match(gameSrc, /beginnerMode\s*\?\s*\[\{ id: "coach"/);
    assert.match(gameSrc, /Live coaching is turned off in distraction-free Normal mode/);
  });
});
