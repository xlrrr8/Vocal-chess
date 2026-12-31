// Zero-dependency automated tests for Milestone 2:
//   - UCI protocol parsing & mate/perspective math
//   - Centipawn-loss (CPL) analysis, classification & cancellation
//   - Game persistence, corrupt-storage recovery & PGN import/export validation
//   - EngineManager lifecycle, fallback & abort behavior
//   - Color-selection voice commands ("play as white" / "play as black")

const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { describe, it } = require("node:test");
const ts = require("typescript");
const { Chess } = require("chess.js");

const projectRoot = path.resolve(__dirname, "..");
process.env.NODE_PATH = [
  path.join(projectRoot, "node_modules"),
  process.env.NODE_PATH || "",
]
  .filter(Boolean)
  .join(path.delimiter);
Module._initPaths();

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-m2-"));

function compileTs(relPath) {
  const fullPath = path.join(projectRoot, relPath);
  let source = fs.readFileSync(fullPath, "utf8");
  // Node's CJS test loader rejects `import.meta` inside a CommonJS module;
  // Web Workers are unavailable in Node tests and EngineManager falls back to sync.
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

compileTs("src/gameModes.ts");
compileTs("src/ChessEngine.ts");
compileTs("src/engine/types.ts");
const uciParser = require(compileTs("src/engine/uciParser.ts"));
compileTs("src/engine/stockfishProvider.ts");
const engineManager = require(compileTs("src/engine/engineManager.ts"));
const analysis = require(compileTs("src/engine/analysis.ts"));
const persistence = require(compileTs("src/gamePersistence.ts"));
const handsFree = require(compileTs("src/handsFreeCommands.ts"));

process.on("exit", () => {
  try {
    fs.rmSync(outDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors.
  }
});

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

describe("UCI parser & perspective / mate score math", () => {
  it("parses cp, mate, depth, multipv, and pv from info lines", () => {
    const cp = uciParser.parseUciInfoLine(
      "info depth 14 seldepth 20 multipv 1 score cp -135 nodes 10000 pv e7e5 g1f3 b8c6"
    );
    assert.deepEqual(cp, {
      depth: 14,
      multipv: 1,
      score: { type: "cp", value: -135 },
      pv: ["e7e5", "g1f3", "b8c6"],
    });

    const mate = uciParser.parseUciInfoLine(
      "info depth 8 score mate 3 pv d8h4 g3h4 f8b4"
    );
    assert.deepEqual(mate.score, { type: "mate", value: 3 });
  });

  it("parses bestmove lines including ponder and (none)", () => {
    assert.deepEqual(uciParser.parseUciBestMoveLine("bestmove e2e4 ponder e7e5"), {
      bestMove: "e2e4",
      ponder: "e7e5",
    });
    assert.deepEqual(uciParser.parseUciBestMoveLine("bestmove (none)"), {
      bestMove: null,
      ponder: null,
    });
  });

  it("normalizes side-to-move scores to White perspective", () => {
    assert.deepEqual(
      uciParser.normalizeScoreToWhite({ type: "cp", value: 120 }, "w"),
      { type: "cp", value: 120 }
    );
    assert.deepEqual(
      uciParser.normalizeScoreToWhite({ type: "cp", value: 120 }, "b"),
      { type: "cp", value: -120 }
    );
    assert.deepEqual(
      uciParser.normalizeScoreToWhite({ type: "mate", value: -2 }, "b"),
      { type: "mate", value: 2 }
    );
  });

  it("computes CPL accurately across White/Black and mate transitions", () => {
    // Winning move for White stays 0 CPL (never flagged as a blunder!)
    assert.equal(
      uciParser.computeCentipawnLoss(
        { type: "cp", value: 50 },
        { type: "cp", value: 450 },
        "w"
      ),
      0
    );
    // White drops +350 cp -> 350 CPL (blunder)
    assert.equal(
      uciParser.computeCentipawnLoss(
        { type: "cp", value: 200 },
        { type: "cp", value: -150 },
        "w"
      ),
      350
    );
    assert.equal(uciParser.classifyCentipawnLoss(350), "blunder");
    // Black drops from -150 (good for Black) to +100 (good for White) -> 250 CPL (mistake)
    assert.equal(
      uciParser.computeCentipawnLoss(
        { type: "cp", value: -150 },
        { type: "cp", value: 100 },
        "b"
      ),
      250
    );
    assert.equal(uciParser.classifyCentipawnLoss(250), "mistake");
    // Missing a forced mate is always a severe blunder
    const missedMate = uciParser.computeCentipawnLoss(
      { type: "mate", value: 2 },
      { type: "cp", value: 100 },
      "w"
    );
    assert.ok(missedMate > 5000);
    assert.equal(uciParser.classifyCentipawnLoss(missedMate), "blunder");
    // Mate in 1 scores higher than Mate in 3
    assert.ok(
      uciParser.scoreToComparableCp({ type: "mate", value: 1 }) >
        uciParser.scoreToComparableCp({ type: "mate", value: 3 })
    );
  });

  it("formats engine scores clearly", () => {
    assert.equal(uciParser.formatEngineScore({ type: "cp", value: 125 }), "+1.25");
    assert.equal(uciParser.formatEngineScore({ type: "cp", value: -40 }), "-0.40");
    assert.equal(uciParser.formatEngineScore({ type: "mate", value: 3 }), "M3");
    assert.equal(uciParser.formatEngineScore({ type: "mate", value: -2 }), "-M2");
  });
});

describe("Genuine CPL game analyzer", () => {
  it("analyzes Fool's Mate accurately with honest ACPL (no fake accuracy %)", async () => {
    const game = new Chess();
    game.move("f3");
    game.move("e5");
    game.move("g4");
    game.move("Qh4#");
    const history = game.history({ verbose: true });

    const provider = new engineManager.SyncMinimaxProvider();
    const progressEvents = [];
    const result = await analysis.analyzeGame(history, provider, {
      depth: 2,
      budgetMsPerMove: 300,
      onProgress: (p) => progressEvents.push(p),
    });

    assert.equal(result.cancelled, false);
    assert.equal(result.totalPlies, 4);
    assert.equal(result.analyzedPlies, 4);
    assert.equal(progressEvents.length, 4);
    assert.equal("whiteAccuracy" in result, false); // No invented accuracy!
    assert.equal(typeof result.whiteAcpl, "number");
    assert.equal(typeof result.blackAcpl, "number");
    // g4 allowing Qh4# must be flagged as a blunder
    const g4 = result.moves.find((m) => m.san === "g4");
    assert.equal(g4.classification, "blunder");
    // Qh4# delivers checkmate
    const qh4 = result.moves.find((m) => m.san === "Qh4#");
    assert.match(qh4.explanation, /checkmate/i);
  });

  it("does not flag a winning capture as a blunder", async () => {
    // White knight captures an undefended Black queen
    const startFen = "4k3/8/8/3q4/8/4N3/8/4K3 w - - 0 1";
    const game = new Chess(startFen);
    game.move("Nxd5");
    const provider = new engineManager.SyncMinimaxProvider();
    const res = await analysis.analyzeGame(game.history({ verbose: true }), provider, {
      initialFen: startFen,
      depth: 1,
      budgetMsPerMove: 200,
    });
    assert.equal(res.moves[0].classification, "best");
    assert.equal(res.moves[0].centipawnLoss, 0);
  });

  it("supports immediate cancellation via AbortController", async () => {
    const game = new Chess();
    game.move("e4");
    game.move("e5");
    game.move("Nf3");
    const ac = new AbortController();
    ac.abort();

    const provider = new engineManager.SyncMinimaxProvider();
    const res = await analysis.analyzeGame(game.history({ verbose: true }), provider, {
      depth: 2,
      signal: ac.signal,
    });
    assert.equal(res.cancelled, true);
    assert.equal(res.analyzedPlies, 0);
  });
});

describe("Persistence & PGN import/export validation", () => {
  it("saves, loads, validates, and clears unfinished games", () => {
    const storage = createMemoryStorage();
    const game = new Chess();
    game.move("e4");
    game.move("c5");

    const settings = {
      isAiMode: true,
      playerColor: "b",
      difficulty: "hard",
      animations: true,
      announceMoves: false,
      hintsEnabled: true,
      legalHighlights: true,
    };

    assert.equal(persistence.saveGame(game, "beginner", settings, storage), true);
    const loaded = persistence.loadSavedGame(storage);
    assert.ok(loaded);
    assert.equal(loaded.mode, "beginner");
    assert.equal(loaded.moveCount, 2);
    assert.equal(loaded.settings.playerColor, "b");
    assert.equal(loaded.settings.difficulty, "hard");
    assert.equal(loaded.fen, game.fen());

    persistence.clearSavedGame(storage);
    assert.equal(persistence.loadSavedGame(storage), null);
  });

  it("safely rejects corrupt storage payloads", () => {
    const storage = createMemoryStorage();
    storage.setItem(persistence.STORAGE_KEY, "{not-json");
    assert.equal(persistence.loadSavedGame(storage), null);

    storage.setItem(
      persistence.STORAGE_KEY,
      JSON.stringify({ version: 99, mode: "normal", pgn: "1. e4", fen: "", settings: {} })
    );
    assert.equal(persistence.loadSavedGame(storage), null);
  });

  it("exports valid PGN with headers and validates imported PGNs safely", () => {
    const game = new Chess();
    game.move("e4");
    game.move("e5");
    game.move("Nf3");

    const exported = persistence.exportGameToPgn(game, {
      mode: "normal",
      isAiMode: true,
      playerColor: "w",
    });
    assert.match(exported, /\[Event "Vocal Chess 2\.0 Game"\]/);
    assert.match(exported, /\[White "Player"\]/);
    assert.match(exported, /\[Black "Vocal Chess Engine"\]/);

    const imported = persistence.validateAndParsePgn(exported);
    assert.equal(imported.ok, true);
    assert.equal(imported.moveCount, 3);
    assert.equal(imported.fen, game.fen());

    // Reject empty, malformed, and oversized PGNs
    assert.equal(persistence.validateAndParsePgn("   ").ok, false);
    assert.equal(persistence.validateAndParsePgn("1. e4 InvalidMove99").ok, false);
    assert.equal(
      persistence.validateAndParsePgn("x".repeat(persistence.MAX_PGN_BYTES + 10)).ok,
      false
    );
  });
});

describe("EngineManager lifecycle & voice color commands", () => {
  it("falls back cleanly to sync Minimax in Node (no Worker) and evaluates legally", async () => {
    const mgr = new engineManager.EngineManager();
    await mgr.init();
    assert.equal(mgr.kind, "minimax-sync");

    const game = new Chess();
    const res = await mgr.evaluate({ fen: game.fen(), depth: 2, budgetMs: 300 });
    assert.ok(res.bestMove);
    assert.equal(res.backend, "minimax-sync");
    // Ensure returned move is legal
    const moved = game.move({
      from: res.bestMove.slice(0, 2),
      to: res.bestMove.slice(2, 4),
      ...(res.bestMove.length >= 5 ? { promotion: res.bestMove[4] } : {}),
    });
    assert.ok(moved);
    mgr.dispose();
  });

  it("parses play as white / black voice commands accurately", () => {
    assert.equal(handsFree.parseControl("play as white"), "play-white");
    assert.equal(handsFree.parseControl("play as black"), "play-black");
    assert.equal(handsFree.parseControl("switch to black"), "play-black");
  });
});
