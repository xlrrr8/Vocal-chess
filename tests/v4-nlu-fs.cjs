// Vocal Chess — Natural Language, Relational Moves, Illegal-Move Explainer,
// Voice Personalities, Duplicate-Move Guard & Distraction-Free Fullscreen Tests.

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

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-v43-"));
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

const nlp = require(compileTs("src/nlp.ts"));
const rel = require(compileTs("src/chess/relationalNlp.ts"));
const personas = require(compileTs("src/voice/voicePersonalities.ts"));
compileTs("src/engine/types.ts");
compileTs("src/engine/tactics.ts");
compileTs("src/ChessEngine.ts");
compileTs("src/beginnerCoach.ts");
compileTs("src/handsFreeCommands.ts");
compileTs("src/voiceAssistance.ts");
compileTs("src/agents/chess/semanticClassifier.ts");
const { ChessIntentRouter } = require(compileTs("src/agents/chess/intentRouter.ts"));

process.on("exit", () => {
  try { fs.rmSync(outDir, { recursive: true, force: true }); } catch {}
});

describe("Natural-Language Chess Phrasings & Relational Move Resolution", () => {
  it("accepts natural English phrasings for knight to c3 without fixed-command rigidity", () => {
    for (const phrase of [
      "Knight C3",
      "Move my knight to C3",
      "Can you play knight to C3?",
      "I want to move my knight to C3",
    ]) {
      const g = new Chess();
      const res = nlp.parseVoiceToMove(phrase, g);
      assert.equal(res.action, "move", `Expected move for "${phrase}", got ${res.action}`);
      assert.equal(res.parsedMove.san, "Nc3", `Expected Nc3 for "${phrase}"`);
    }
  });

  it("resolves spatial/relational move instructions deterministically and never guesses", () => {
    // From start position, pawn in front of White king (e2) has e3 & e4 -> ambiguous!
    const start = new Chess();
    const ambig = rel.resolveRelationalMove("move the pawn in front of my king", start);
    assert.ok(ambig);
    assert.equal(ambig.kind, "ambiguous");
    assert.equal(ambig.moves.length, 2);

    // If explicitly specifying destination e4 -> single legal match!
    const single = rel.resolveRelationalMove("move the pawn in front of my king to e4", start);
    assert.ok(single);
    assert.equal(single.kind, "single");
    assert.equal(single.moves[0].san, "e4");

    // Knight on kingside (g1) -> Nf3/Nh3 ambiguous until narrowed
    const ks = rel.resolveRelationalMove("move the knight on the kingside to f3", start);
    assert.ok(ks);
    assert.equal(ks.kind, "single");
    assert.equal(ks.moves[0].san, "Nf3");

    // After 1. f3 e5 2. g4 Qh4#, king is in checkmate -> illegal move explainer is honest
    const mateFen = "rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3";
    assert.match(rel.explainIllegalMove(mateFen), /checkmate/i);

    // Check / own-piece occupancy / wrong-turn explanations
    const occ = rel.explainIllegalMove(start.fen(), { from: "a1", to: "a2" });
    assert.match(occ, /already occupying|own pawn/i);
    const wrongTurn = rel.explainIllegalMove(start.fen(), { from: "e7", to: "e5" });
    assert.match(wrongTurn, /White's turn/i);
    const inCheck = rel.explainIllegalMove("4k3/8/8/8/8/8/4r3/4K3 w - - 0 1");
    assert.match(inCheck, /in check/i);
  });

  it("detects natural cancellation phrases without false positives", () => {
    assert.equal(rel.isNaturalCancelMove("Actually, cancel that move"), true);
    assert.equal(rel.isNaturalCancelMove("never mind undo"), true);
    assert.equal(rel.isNaturalCancelMove("wait cancel that"), true);
    assert.equal(rel.isNaturalCancelMove("forget that move please"), true);
    assert.equal(rel.isNaturalCancelMove("knight to f3"), false);
    assert.equal(rel.isNaturalCancelMove("what should I play next"), false);
  });

  it("routes opponent's last move and illegal-move explanation intents accurately", () => {
    const router = new ChessIntentRouter();
    const snap = {
      fen: new Chess().fen(),
      history: [],
      mode: "beginner",
      playerColor: "w",
      isAiMode: true,
      difficulty: "easy",
      hintsEnabled: true,
      paused: false,
    };
    const mem = { lastIntentKind: null, lastResponseText: null, lastSimpleText: null, lastTopic: null, lastEntity: null, lastGroundedFacts: [], recentTurns: [] };

    const opp = router.route("What was my opponent's last move?", snap, mem);
    assert.equal(opp.kind, "previous_move");
    assert.equal(opp.target, "opponent_last");

    const ill = router.route("Why is this move illegal?", snap, mem);
    assert.equal(ill.kind, "illegal_move_reason");

    const next = router.route("What should I play next?", snap, mem);
    assert.equal(next.kind, "better_move");
  });
});

describe("Voice Personalities, Fullscreen & Mobile-First Wiring", () => {
  it("provides 5 original male/female Indian & International English voice personalities", () => {
    assert.equal(personas.VOICE_PERSONALITIES.length, 5);
    assert.ok(personas.VOICE_PERSONALITIES.some((p) => p.accent === "en-IN"));
    assert.ok(personas.VOICE_PERSONALITIES.some((p) => p.accent === "en-US"));
    assert.ok(personas.VOICE_PERSONALITIES.some((p) => p.accent === "en-GB"));
    assert.ok(personas.VOICE_PERSONALITIES.some((p) => p.genderHint === "male"));
    assert.ok(personas.VOICE_PERSONALITIES.some((p) => p.genderHint === "female"));
  });

  it("wires distraction-free fullscreen, mobile landscape CSS, duplicate-move guard, and normal-mode collapsible extras", () => {
    const gameSrc = fs.readFileSync(path.join(REPO_ROOT, "src/Game.tsx"), "utf8");
    const fsCss = fs.readFileSync(path.join(REPO_ROOT, "src/design-system/v4-fullscreen.css"), "utf8");
    const mainSrc = fs.readFileSync(path.join(REPO_ROOT, "src/main.tsx"), "utf8");

    assert.match(gameSrc, /data-fullscreen-mode=/);
    assert.match(gameSrc, /Exit Fullscreen/);
    assert.match(gameSrc, /lastAcceptedVoiceRef/);
    assert.match(gameSrc, /resolveRelationalMove/);
    assert.match(gameSrc, /isNaturalCancelMove/);
    assert.match(gameSrc, /v4-normal-extras/);
    assert.match(fsCss, /orientation:\s*landscape/);
    assert.match(fsCss, /data-fullscreen-mode="true"/);
    assert.match(mainSrc, /v4-fullscreen\.css/);
  });
});
