// Regression tests for Vocal Chess 3.0 conversational AI manual-testing fixes:
//   - "explain last" / incomplete move-explanation phrasing
//   - Greetings & wake words ("hey Google", "hello", "thanks") never routed as chess moves
//   - Off-topic chatter ("what's the weather") isolated safely from move parsing
//   - Depth-enriched move explanations (center control, diagonal opening, development, material/phase)
//   - Varied, context-aware unknown fallbacks instead of repeating generic COACH_HELP
//   - Multi-turn contextual follow-up resolution ("explain last" -> "explain it more simply" -> "why?")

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

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-conv-"));

function compileTs(relPath) {
  const fullPath = path.join(REPO_ROOT, relPath);
  let source = fs.readFileSync(fullPath, "utf8");
  source = source
    .replace(/typeof\s+import\.meta/g, '"undefined"')
    .replace(/import\.meta\.env/g, "undefined")
    .replace(/import\.meta\.url/g, '"file:///local-test"');
  const result = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });
  const relJs = relPath.replace(/^src[\\/]/, "").replace(/\.ts$/, ".js");
  const outPath = path.join(outDir, relJs);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, result.outputText, "utf8");
  return outPath;
}

for (const file of [
  "src/gameModes.ts",
  "src/engine/types.ts",
  "src/engine/agentInterfaces.ts",
  "src/engine/uciParser.ts",
  "src/engine/tactics.ts",
  "src/chess/relationalNlp.ts",
  "src/agents/chess/semanticClassifier.ts",
  "src/ChessEngine.ts",
  "src/engine/stockfishProvider.ts",
  "src/engine/engineManager.ts",
  "src/nlp.ts",
  "src/handsFreeCommands.ts",
  "src/voiceAssistance.ts",
  "src/beginnerCoach.ts",
  "src/agents/core/types.ts",
  "src/agents/core/registry.ts",
  "src/agents/core/memory.ts",
  "src/agents/core/orchestrator.ts",
  "src/agents/chess/types.ts",
  "src/agents/chess/chessTools.ts",
  "src/agents/chess/boardFacts.ts",
  "src/agents/chess/factVerifier.ts",
  "src/agents/chess/intentRouter.ts",
  "src/agents/chess/agents.ts",
  "src/agents/chess/createChessOrchestrator.ts",
]) {
  compileTs(file);
}

const { createChessOrchestrator } = require(path.join(outDir, "agents/chess/createChessOrchestrator.js"));
const { parseCoach } = require(path.join(outDir, "beginnerCoach.js"));

process.on("exit", () => {
  try { fs.rmSync(outDir, { recursive: true, force: true }); } catch {}
});

function makeSnap(game) {
  return {
    fen: game.fen(),
    history: game.history({ verbose: true }),
    mode: "beginner",
    playerColor: "w",
    isAiMode: true,
    difficulty: "easy",
    hintsEnabled: true,
    paused: false,
  };
}

describe("Vocal Chess 3.0 — Conversational AI Fixes", () => {
  it("supports 'explain last', incomplete phrases, and 'explain that' in router and beginnerCoach", async () => {
    assert.deepEqual(parseCoach("explain last"), { kind: "last" });
    assert.deepEqual(parseCoach("explain previous"), { kind: "last" });
    assert.deepEqual(parseCoach("last move"), { kind: "last" });
    assert.deepEqual(parseCoach("what next"), { kind: "hint" });

    const sys = createChessOrchestrator(() => null);
    const game = new Chess();
    game.move("e4");
    const snap = makeSnap(game);

    const r = await sys.orchestrator.handle({
      input: "explain last",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(r.ok, true);
    assert.equal(r.intentKind, "previous_move");
    assert.match(r.text, /e4/);
    assert.match(r.text, /center/i);
    assert.match(r.text, /diagonals/i);
    assert.match(r.text, /opening/i);
  });

  it("isolates greetings and wake words like 'hey Google' from chess move parsing", async () => {
    const sys = createChessOrchestrator(() => null);
    const game = new Chess();
    const snap = makeSnap(game);

    for (const phrase of ["hey Google", "OK Google", "hey Siri", "hello", "thank you", "good morning"]) {
      const r = await sys.orchestrator.handle({
        input: phrase,
        state: snap,
        getCurrentState: () => snap,
      });
      assert.equal(r.intentKind, "greeting", `Expected greeting for "${phrase}"`);
      assert.equal(r.mutatesState, false);
      assert.equal(r.ok, true);
    }
  });

  it("handles unrelated off-topic chatter gracefully without touching the board", async () => {
    const sys = createChessOrchestrator(() => null);
    const game = new Chess();
    const snap = makeSnap(game);

    for (const phrase of ["what's the weather today", "set a timer for 5 minutes", "tell me a joke"]) {
      const r = await sys.orchestrator.handle({
        input: phrase,
        state: snap,
        getCurrentState: () => snap,
      });
      assert.equal(r.intentKind, "off_topic", `Expected off_topic for "${phrase}"`);
      assert.equal(r.mutatesState, false);
      assert.match(r.text, /unrelated|didn't touch/i);
    }
  });

  it("varies concise context-aware fallback replies instead of repeating COACH_HELP walls", async () => {
    const sys = createChessOrchestrator(() => null);
    const game = new Chess();
    game.move("e4");
    const snap = makeSnap(game);

    const r1 = await sys.orchestrator.handle({
      input: "blorb zingle flarp",
      state: snap,
      getCurrentState: () => snap,
    });
    const r2 = await sys.orchestrator.handle({
      input: "quux plonk snorf",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(r1.intentKind, "unknown");
    assert.equal(r2.intentKind, "unknown");
    assert.notEqual(r1.text, r2.text, "Fallback replies should vary instead of repeating identically");
    assert.equal(r1.text.length < 180, true, "Fallback should be concise, not a wall of instructions");
  });

  it("maintains multi-turn conversational context ('explain last' -> 'explain it more simply' -> 'why?')", async () => {
    const sys = createChessOrchestrator(() => null);
    const game = new Chess();
    game.move("e4");
    game.move("e5");
    game.move("Nf3");
    const snap = makeSnap(game);

    const t1 = await sys.orchestrator.handle({
      input: "explain last",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.match(t1.text, /Nf3/);
    assert.match(t1.text, /develops/i);

    const t2 = await sys.orchestrator.handle({
      input: "explain it more simply",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(t2.intentKind, "followup_simpler");
    assert.match(t2.text, /knight/i);

    const t3 = await sys.orchestrator.handle({
      input: "why?",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(t3.intentKind, "followup_why");
    assert.match(t3.text, /Nf3/);
  });
});
