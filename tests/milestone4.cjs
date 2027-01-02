// Automated tests for Milestone 4 (Final Refinement & Release Readiness):
//   - Restricted read-only `get_learning_summary` tool (privacy-minimized, no raw FEN/PII)
//   - Coaching agent honesty when LearningProfile is empty or disabled
//   - Coaching agent grounded recommendations when LearningProfile has recorded mistakes/games
//   - Underpromotion legality (Queen, Rook, Bishop, Knight) on click/move model
//   - Live Groq smoke test script guard (exits 0 with 0 requests without --confirm-live)
//   - Accessibility contract checks (skip link, main landmark, Ctrl+M shortcut, PromotionDialog)

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { describe, it } = require("node:test");
const ts = require("typescript");
const { Chess } = require("chess.js");

const REPO_ROOT = path.resolve(__dirname, "..");
process.env.NODE_PATH = [
  path.join(REPO_ROOT, "node_modules"),
  process.env.NODE_PATH || "",
]
  .filter(Boolean)
  .join(path.delimiter);
Module._initPaths();

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-m4-"));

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
  "src/learning/learningProfile.ts",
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

const { createChessTools } = require(path.join(outDir, "agents/chess/chessTools.js"));
const { createChessOrchestrator } = require(path.join(outDir, "agents/chess/createChessOrchestrator.js"));
const { createEmptyLearningProfile: createDefaultProfile } = require(path.join(outDir, "learning/learningProfile.js"));

process.on("exit", () => {
  try {
    fs.rmSync(outDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors.
  }
});

function makeSnap(game, learningProfile) {
  return {
    fen: game.fen(),
    history: game.history({ verbose: true }),
    mode: "beginner",
    playerColor: "w",
    isAiMode: true,
    difficulty: "easy",
    hintsEnabled: true,
    paused: false,
    learningProfile,
  };
}

describe("Restricted read-only get_learning_summary tool", () => {
  it("is read-only and minimizes data without leaking raw FENs or timestamps", async () => {
    const bundle = createChessTools(() => null);
    const tool = bundle.tools.find((t) => t.name === "get_learning_summary");
    assert.ok(tool, "get_learning_summary tool must be registered");
    assert.equal(tool.readOnly, true);

    const profile = createDefaultProfile();
    profile.gamesPlayed = 3;
    profile.commonMistakes = { blunder: 2, mistake: 4, inaccuracy: 1 };
    profile.openingHabits = { e4: 3, d4: 1 };
    profile.recurringWeaknesses = { blunder: 2, hanging_piece: 3 };
    profile.savedMistakes = [
      {
        id: "m1",
        beforeFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        playedSan: "f3",
        bestMoveSan: "e4",
        centipawnLoss: 250,
        classification: "blunder",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ];

    const res = await tool.execute({ profile });
    assert.equal(res.ok, true);
    assert.equal(res.data.hasHistory, true);
    assert.equal(res.data.gamesPlayed, 3);
    assert.equal(res.data.topOpening, "e4");
    assert.equal(res.data.topWeakness, "hanging_piece");
    assert.equal(res.data.recommendedCategory, "mistake_revision");

    const serialized = JSON.stringify(res.data);
    assert.equal(serialized.includes("rnbqkbnr"), false, "Must not leak raw FENs");
    assert.equal(serialized.includes("2026-01-01"), false, "Must not leak timestamps");
  });

  it("handles disabled or empty profiles honestly", async () => {
    const bundle = createChessTools(() => null);
    const tool = bundle.tools.find((t) => t.name === "get_learning_summary");

    const empty = createDefaultProfile();
    const emptyRes = await tool.execute({ profile: empty });
    assert.equal(emptyRes.data.enabled, true);
    assert.equal(emptyRes.data.hasHistory, false);
    assert.match(emptyRes.groundedFacts.join(" "), /Not enough recorded game history/i);

    const disabled = { ...createDefaultProfile(), enabled: false, gamesPlayed: 5 };
    const disRes = await tool.execute({ profile: disabled });
    assert.equal(disRes.data.enabled, false);
    assert.equal(disRes.data.hasHistory, false);
    assert.match(disRes.groundedFacts.join(" "), /disabled/i);
  });
});

describe("Coaching agent personalized LearningProfile integration", () => {
  it("reports honestly when there is no learning history", async () => {
    const sys = createChessOrchestrator(() => null);
    const game = new Chess();
    const snap = makeSnap(game, createDefaultProfile());

    const rec = await sys.orchestrator.handle({
      input: "Based on my previous games, what should I practice today?",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(rec.intentKind, "practice_recommendation");
    assert.match(rec.text, /don't have enough recorded game history/i);
  });

  it("recommends Mistake Revision or Tactical Puzzles based on actual recorded profile", async () => {
    const sys = createChessOrchestrator(() => null);
    const game = new Chess();

    const pMistake = createDefaultProfile();
    pMistake.gamesPlayed = 2;
    pMistake.commonMistakes = { blunder: 1, mistake: 2, inaccuracy: 0 };
    pMistake.savedMistakes = [
      {
        id: "m1",
        beforeFen: game.fen(),
        playedSan: "f3",
        bestMoveSan: "e4",
        centipawnLoss: 220,
        classification: "blunder",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ];
    const snap1 = makeSnap(game, pMistake);
    const rec1 = await sys.orchestrator.handle({
      input: "Based on my previous games, what should I practice today?",
      state: snap1,
      getCurrentState: () => snap1,
    });
    assert.match(rec1.text, /Mistake Revision/i);
    assert.match(rec1.text, /1 saved mistake/i);

    const pTactical = createDefaultProfile();
    pTactical.gamesPlayed = 4;
    pTactical.commonMistakes = { blunder: 3, mistake: 1, inaccuracy: 2 };
    pTactical.recurringWeaknesses = { blunder: 3 };
    const snap2 = makeSnap(game, pTactical);
    const rec2 = await sys.orchestrator.handle({
      input: "Based on my previous games, what should I practice today?",
      state: snap2,
      getCurrentState: () => snap2,
    });
    assert.match(rec2.text, /Tactical Puzzles/i);
    assert.match(rec2.text, /3 blunder/i);
  });

  it("respects disabled history flag inside coaching agent", async () => {
    const sys = createChessOrchestrator(() => null);
    const game = new Chess();
    const pDisabled = { ...createDefaultProfile(), enabled: false, gamesPlayed: 9 };
    const snap = makeSnap(game, pDisabled);

    const res = await sys.orchestrator.handle({
      input: "Based on my previous games, what should I practice today?",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.match(res.text, /disabled|don't have enough/i);
  });
});

describe("Underpromotion legality & smoke-script safety guard", () => {
  it("supports all four promotion pieces (q, r, b, n) cleanly", () => {
    const baseFen = "4k3/P7/8/8/8/8/8/4K3 w - - 0 1";
    for (const promo of ["q", "r", "b", "n"]) {
      const g = new Chess(baseFen);
      const legal = g.moves({ verbose: true }).filter((m) => m.from === "a7" && m.to === "a8");
      assert.equal(legal.length, 4);
      const moved = g.move({ from: "a7", to: "a8", promotion: promo });
      assert.ok(moved);
      assert.equal(moved.promotion, promo);
    }
  });

  it("smoke-coach.cjs skips live requests cleanly without --confirm-live", () => {
    const out = execFileSync(process.execPath, [path.join(REPO_ROOT, "scripts/smoke-coach.cjs")], {
      encoding: "utf8",
    });
    assert.match(out, /skipped/i);
    assert.match(out, /--confirm-live/);
  });

  it("verifies Milestone 4 accessibility wiring across key source files", () => {
    const appSrc = fs.readFileSync(path.join(REPO_ROOT, "src/App.tsx"), "utf8");
    const appShellSrc = fs.readFileSync(path.join(REPO_ROOT, "src/components/AppShell.tsx"), "utf8");
    const homeSrc = fs.readFileSync(path.join(REPO_ROOT, "src/HomePage.tsx"), "utf8");
    const modeSrc = fs.readFileSync(path.join(REPO_ROOT, "src/ModeSelection.tsx"), "utf8");
    const gameSrc = fs.readFileSync(path.join(REPO_ROOT, "src/Game.tsx"), "utf8");
    const voiceSrc = fs.readFileSync(path.join(REPO_ROOT, "src/VoiceController.tsx"), "utf8");
    const boardSrc = fs.readFileSync(path.join(REPO_ROOT, "src/ChessBoard.tsx"), "utf8");

    assert.match(appSrc, /className="skip-link"/);
    assert.match(appShellSrc, /<main id="main-content"/);
    assert.match(homeSrc, /<AppShell/);
    assert.match(modeSrc, /<AppShell/);
    assert.match(gameSrc, /<main id="main-content"/);
    assert.match(gameSrc, /PromotionDialog/);
    assert.match(gameSrc, /learningProfile,/);
    assert.match(voiceSrc, /event\.ctrlKey/);
    assert.match(boardSrc, /event\.key === "Home"/);
    assert.match(boardSrc, /event\.key === "PageDown"/);
  });
});
