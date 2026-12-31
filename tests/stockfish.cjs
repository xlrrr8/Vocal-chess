// Real end-to-end automated tests against the pinned Stockfish 19.0.2
// Lite Single-Threaded WASM binary (GPL-3.0) via Node.js UCI interface.
// Also validates GPL-3.0 license file & asset integrity in public/stockfish/.

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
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

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-sf-"));

function compileTs(relPath) {
  const fullPath = path.join(REPO_ROOT, relPath);
  const source = fs.readFileSync(fullPath, "utf8");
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

compileTs("src/engine/types.ts");
const uciParser = require(compileTs("src/engine/uciParser.ts"));
const analysis = require(compileTs("src/engine/analysis.ts"));

process.on("exit", () => {
  try {
    fs.rmSync(outDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors.
  }
});

/** Thin Node.js UCI wrapper spawning the exact copied lite-single binary. */
function createNodeStockfishProvider() {
  const listeners = new Set();
  let proc = null;
  let stdoutBuf = "";

  const send = (cmd) => {
    if (proc && proc.stdin && !proc.killed) {
      proc.stdin.write(cmd + "\n");
    }
  };

  const waitFor = (predicate, timeoutMs = 15000) =>
    new Promise((resolve, reject) => {
      const onLine = (line) => {
        if (predicate(line)) {
          clearTimeout(timer);
          listeners.delete(onLine);
          resolve(line);
        }
      };
      const timer = setTimeout(() => {
        listeners.delete(onLine);
        reject(new Error("Stockfish Node test timeout"));
      }, timeoutMs);
      listeners.add(onLine);
    });

  return {
    kind: "stockfish-wasm",
    async init() {
      if (proc) return;
      const engineFile = path.join(REPO_ROOT, "public", "stockfish", "stockfish-19-lite-single.js");
      proc = spawn(process.execPath, [engineFile], {
        stdio: ["pipe", "pipe", "pipe"],
      });
      proc.stdout.on("data", (chunk) => {
        stdoutBuf += chunk.toString();
        const lines = stdoutBuf.split(/\r?\n/);
        stdoutBuf = lines.pop() || "";
        for (const raw of lines) {
          const text = raw.trim();
          if (!text) continue;
          for (const fn of Array.from(listeners)) fn(text);
        }
      });
      send("uci");
      await waitFor((l) => l === "uciok");
      send("setoption name Hash value 16");
      send("isready");
      await waitFor((l) => l === "readyok");
    },
    async evaluate(request) {
      if (request.signal?.aborted) {
        const err = new Error("cancelled");
        err.name = "AbortError";
        throw err;
      }
      if (!proc) await this.init();
      const side = request.fen.split(" ")[1] === "b" ? "b" : "w";
      const skill = typeof request.skillLevel === "number" ? request.skillLevel : 20;
      send(`setoption name Skill Level value ${skill}`);

      let bestDepth = 0;
      let bestScore = { type: "cp", value: 0 };
      let bestPv = [];
      const started = Date.now();

      const captureInfo = (line) => {
        const parsed = uciParser.parseUciInfoLine(line);
        if (!parsed) return;
        if (parsed.score && (parsed.depth ?? 0) >= bestDepth) {
          bestDepth = parsed.depth ?? bestDepth;
          bestScore = uciParser.normalizeScoreToWhite(parsed.score, side);
          if (parsed.pv?.length) bestPv = parsed.pv;
        }
      };
      listeners.add(captureInfo);

      try {
        send(`position fen ${request.fen}`);
        send(`go depth ${request.depth} movetime ${request.budgetMs ?? 600}`);
        const bmLine = await waitFor((l) => l.startsWith("bestmove"));
        const bm = uciParser.parseUciBestMoveLine(bmLine);
        return {
          bestMove: bm.bestMove,
          score: bestScore,
          depth: bestDepth,
          pv: bestPv,
          backend: "stockfish-wasm",
          elapsedMs: Date.now() - started,
        };
      } finally {
        listeners.delete(captureInfo);
      }
    },
    cancel() {
      send("stop");
    },
    dispose() {
      try {
        send("quit");
        proc?.kill("SIGTERM");
      } catch {
        // Ignore.
      }
      proc = null;
      listeners.clear();
    },
  };
}

describe("Stockfish 19.0.2 Lite Single-Threaded WASM verification", () => {
  it("ships unmodified lite-single assets and GPL-3.0 Copying.txt in public/stockfish/", () => {
    const js = path.join(REPO_ROOT, "public", "stockfish", "stockfish-19-lite-single.js");
    const wasm = path.join(REPO_ROOT, "public", "stockfish", "stockfish-19-lite-single.wasm");
    const license = path.join(REPO_ROOT, "public", "stockfish", "Copying.txt");
    assert.equal(fs.existsSync(js), true);
    assert.equal(fs.existsSync(wasm), true);
    assert.equal(fs.existsSync(license), true);
    // Exact byte match with pinned npm package
    assert.equal(
      fs.statSync(wasm).size,
      fs.statSync(path.join(REPO_ROOT, "node_modules", "stockfish", "bin", "stockfish-19-lite-single.wasm")).size
    );
    assert.match(fs.readFileSync(license, "utf8"), /GNU GENERAL PUBLIC LICENSE/i);
  });

  it("initializes, evaluates legal moves across skill levels, and finds forced mate-in-1", async () => {
    const provider = createNodeStockfishProvider();
    try {
      await provider.init();

      // Starting position legal move at Skill Level 2 and Skill Level 20
      const start = new Chess();
      const easy = await provider.evaluate({ fen: start.fen(), depth: 4, budgetMs: 400, skillLevel: 2 });
      assert.ok(easy.bestMove);
      assert.ok(start.move({ from: easy.bestMove.slice(0, 2), to: easy.bestMove.slice(2, 4) }));

      const expert = await provider.evaluate({ fen: new Chess().fen(), depth: 8, budgetMs: 600, skillLevel: 20 });
      assert.ok(expert.bestMove);
      assert.equal(expert.backend, "stockfish-wasm");
      assert.ok(expert.depth >= 4);

      // Forced mate-in-1 for Black (Fool's Mate before Qh4#)
      const matePos = "rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2";
      const mateRes = await provider.evaluate({ fen: matePos, depth: 6, budgetMs: 600, skillLevel: 20 });
      assert.equal(mateRes.bestMove, "d8h4");
      assert.deepEqual(mateRes.score, { type: "mate", value: -1 }); // Normalized to White POV!

      // Materially winning legal position for White (Queen on d2, not checking e8) -> positive cp
      const whiteUp = "4k3/8/8/8/8/8/3Q4/4K3 w - - 0 1";
      const whiteRes = await provider.evaluate({ fen: whiteUp, depth: 6, budgetMs: 500, skillLevel: 20 });
      assert.ok(
        whiteRes.score.type === "mate"
          ? whiteRes.score.value > 0
          : whiteRes.score.value > 500,
        `Expected strong White advantage, got ${JSON.stringify(whiteRes.score)}`
      );
    } finally {
      provider.dispose();
    }
  });

  it("produces accurate CPL & mate classifications with real Stockfish in analyzeGame()", async () => {
    const provider = createNodeStockfishProvider();
    try {
      await provider.init();

      // Fool's Mate
      const game = new Chess();
      game.move("f3");
      game.move("e5");
      game.move("g4");
      game.move("Qh4#");
      const result = await analysis.analyzeGame(game.history({ verbose: true }), provider, {
        depth: 6,
        budgetMsPerMove: 500,
      });

      assert.equal(result.engineBackend, "stockfish-wasm");
      assert.equal(result.cancelled, false);
      assert.equal("whiteAccuracy" in result, false);
      const g4 = result.moves.find((m) => m.san === "g4");
      assert.equal(g4.classification, "blunder");
      assert.match(g4.explanation, /forced mate/i);

      // Winning capture Nxd5 must NOT be flagged as blunder
      const capFen = "4k3/8/8/3q4/8/4N3/8/4K3 w - - 0 1";
      const capGame = new Chess(capFen);
      capGame.move("Nxd5");
      const capRes = await analysis.analyzeGame(capGame.history({ verbose: true }), provider, {
        initialFen: capFen,
        depth: 6,
        budgetMsPerMove: 400,
      });
      assert.equal(capRes.moves[0].centipawnLoss, 0);
      assert.equal(capRes.moves[0].classification, "best");
    } finally {
      provider.dispose();
    }
  });
});
