// Vocal Chess 4.0 — Independent Live-Review Acceptance Regression Suite
// Verifies:
//   1. Compound, paraphrased & unseen natural-language beginner questions
//   2. Honest provenance (`rule-based-semantic`) vs remote model phrasing
//   3. Strict separation between coaching questions and executable moves
//   4. Persistent multi-turn conversation memory (`explain more simply`, `repeat that`)
//   5. Low-confidence clarification instead of generic command dumps
//   6. Fullscreen non-displacing overlay stack, in-container mic button,
//      dev-mode separation to SettingsPage, and zero outdated 3.2 footer branding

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

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-v44-"));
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
  "src/agents/core/memory.ts",
  "src/agents/core/registry.ts",
  "src/agents/core/orchestrator.ts",
  "src/agents/chess/types.ts",
  "src/agents/chess/chessTools.ts",
  "src/agents/chess/boardFacts.ts",
  "src/agents/chess/factVerifier.ts",
  "src/agents/chess/semanticClassifier.ts",
  "src/agents/chess/intentRouter.ts",
  "src/agents/chess/agents.ts",
  "src/agents/chess/createChessOrchestrator.ts",
];
for (const f of files) compileTs(f);

const { createChessOrchestrator } = require(path.join(outDir, "src/agents/chess/createChessOrchestrator.js"));
const { classifySemanticIntent } = require(path.join(outDir, "src/agents/chess/semanticClassifier.js"));

process.on("exit", () => {
  try { fs.rmSync(outDir, { recursive: true, force: true }); } catch {}
});

function makeSnap(pgn) {
  const g = new Chess();
  if (pgn) g.loadPgn(pgn, { strict: false });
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

describe("Vocal Chess 4.0 — Semantic NLU & Compound Question Acceptance", () => {
  it("understands the exact live-review compound beginner question without falling back to generic help", async () => {
    const prompt =
      "I'm new to chess. Why should I bring my knights out before moving my queen, and what should I watch for on the next turn?";
    const cls = classifySemanticIntent(prompt);
    assert.equal(cls.method, "rule-based-semantic");
    assert.equal(cls.isBeginnerPersona, true);
    assert.equal(cls.isCompound, true);
    const concepts = cls.concepts.map((c) => c.concept);
    assert.ok(concepts.includes("queen_timing"), `Expected queen_timing, got ${concepts}`);
    assert.ok(concepts.includes("next_turn_watch"), `Expected next_turn_watch, got ${concepts}`);

    const sys = createChessOrchestrator(() => null);
    const snap = makeSnap("1. e4 e5 2. Nf3 Nc6");
    const res = await sys.orchestrator.handle({ input: prompt, state: snap, getCurrentState: () => snap });
    assert.equal(res.ok, true);
    assert.equal(res.mutatesState, false);
    assert.equal(res.intentKind, "semantic_question");
    assert.equal(res.data.understandingMethod, "rule-based-semantic");
    assert.match(res.text, /queen|9 points/i);
    assert.match(res.text, /tempo|retreat|attack/i);
    assert.match(res.text, /minor piece|knight|bishop/i);
    assert.match(res.text, /watch|next turn|defend/i);
    // Grounded in actual board state (3 undeveloped minor pieces after 2. Nf3)
    assert.match(res.text, /3 minor piece/i);
  });

  it("handles previously unseen paraphrased and compound questions", async () => {
    const sys = createChessOrchestrator(() => null);
    const snap = makeSnap("1. e4 e5 2. Qh5 Nc6");

    const q1 = "Should I rush my queen out early or wait until my bishops are active, and is my king safe?";
    const r1 = await sys.orchestrator.handle({ input: q1, state: snap, getCurrentState: () => snap });
    assert.equal(r1.ok, true);
    assert.equal(r1.mutatesState, false);
    assert.match(r1.text, /already entered the game early/i);
    assert.match(r1.text, /castl|king safe/i);

    const q2 = "What's the difference between a knight and a bishop, and how do I control the center?";
    const r2 = await sys.orchestrator.handle({ input: q2, state: snap, getCurrentState: () => snap });
    assert.equal(r2.ok, true);
    assert.match(r2.text, /Knight = 3.*Bishop = 3|jump over pieces/i);
    assert.match(r2.text, /e4.*d4|center/i);

    const q3 = "How do forks and pins work? Is anything hanging in this position?";
    const r3 = await sys.orchestrator.handle({ input: q3, state: snap, getCurrentState: () => snap });
    assert.equal(r3.ok, true);
    assert.match(r3.text, /fork|pin/i);

    const q4 = "I just started playing. What habits should I practice based on my mistakes?";
    const r4 = await sys.orchestrator.handle({ input: q4, state: snap, getCurrentState: () => snap });
    assert.equal(r4.ok, true);
    assert.match(r4.text, /don't have analyzed game history yet|recorded history/i);
    assert.match(r4.text, /checks.*captures|defended/i);
  });

  it("keeps polite move commands executable while keeping coaching questions strictly read-only", async () => {
    const sys = createChessOrchestrator(() => null);
    const startSnap = makeSnap();

    const moveRes = await sys.orchestrator.handle({
      input: "Can you play knight to C3?",
      state: startSnap,
      getCurrentState: () => startSnap,
    });
    assert.equal(moveRes.intentKind, "move");
    assert.equal(moveRes.mutatesState, true);
    assert.equal(moveRes.data.parsedMove.san, "Nc3");

    const qRes = await sys.orchestrator.handle({
      input: "Why should I move my knight to C3 before my queen?",
      state: startSnap,
      getCurrentState: () => startSnap,
    });
    assert.equal(qRes.intentKind, "semantic_question");
    assert.equal(qRes.mutatesState, false);
  });

  it("preserves multi-turn conversation memory across follow-ups", async () => {
    const sys = createChessOrchestrator(() => null);
    const snap = makeSnap("1. e4 e5");

    const first = await sys.orchestrator.handle({
      input: "Why bring knights out before moving the queen and what should I watch for next?",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(first.ok, true);

    const simpler = await sys.orchestrator.handle({
      input: "Explain that more simply",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(simpler.intentKind, "followup_simpler");
    assert.ok(simpler.text.length > 25 && simpler.text.length <= first.text.length);

    const repeat = await sys.orchestrator.handle({
      input: "Repeat that",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(repeat.intentKind, "followup_repeat");
    assert.ok(repeat.text.length > 25);
  });

  it("asks honest clarification on low-confidence vague questions instead of guessing", () => {
    const vague = classifySemanticIntent("What about that thing?");
    assert.equal(vague.needsClarification, true);
    assert.equal(vague.concepts.length, 0);
  });
});

describe("Vocal Chess 4.0 — Fullscreen Overlays, Mic, Coach Separation & Branding", () => {
  it("keeps fullscreen notifications non-displacing, embeds in-container mic, separates dev controls, and updates 3.2 footer", () => {
    const gameSrc = fs.readFileSync(path.join(REPO_ROOT, "src/Game.tsx"), "utf8");
    const fsCss = fs.readFileSync(path.join(REPO_ROOT, "src/design-system/v4-fullscreen.css"), "utf8");
    const voiceSrc = fs.readFileSync(path.join(REPO_ROOT, "src/VoiceController.tsx"), "utf8");
    const panelSrc = fs.readFileSync(path.join(REPO_ROOT, "src/components/LearningPracticePanel.tsx"), "utf8");
    const settingsSrc = fs.readFileSync(path.join(REPO_ROOT, "src/pages/SettingsPage.tsx"), "utf8");
    const assistantSrc = fs.readFileSync(path.join(REPO_ROOT, "src/pages/AssistantPage.tsx"), "utf8");

    assert.match(gameSrc, /vc-fs-overlay-stack/);
    assert.match(gameSrc, /vc-fs-mic-btn/);
    assert.match(gameSrc, /vocal-chess-toggle-mic/);
    assert.match(fsCss, /position:\s*fixed[\s\S]*\.vc-fs-overlay-stack|vc-fs-overlay-stack[\s\S]*position:\s*fixed/);
    assert.match(voiceSrc, /vocal-chess-toggle-mic/);
    assert.match(voiceSrc, /vocal-chess-mic-state/);
    assert.doesNotMatch(panelSrc, /Developer mode/);
    assert.match(settingsSrc, /vocal-chess-dev-mode/);
    assert.doesNotMatch(gameSrc, /Vocal Chess 3\.2/);
    assert.match(gameSrc, /Vocal Chess 4\.0/);
    assert.match(assistantSrc, /useRef<ChessConversationService/);
    assert.match(assistantSrc, /Rule-based semantic/);
  });
});
