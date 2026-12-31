// Zero-dependency regression tests for NLP and adaptive VAD helpers.
// Compiles src/nlp.ts and src/audioVad.ts to a temporary directory using the
// repository's installed TypeScript compiler, then runs Node's built-in test runner.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { describe, it } = require("node:test");
const ts = require("typescript");
const { Chess } = require("chess.js");

const projectRoot = path.resolve(__dirname, "..");
// Allow transpiled modules inside os.tmpdir() to resolve repository node_modules.
process.env.NODE_PATH = [
  path.join(projectRoot, "node_modules"),
  process.env.NODE_PATH || "",
]
  .filter(Boolean)
  .join(path.delimiter);
Module._initPaths();

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-tests-"));

function compileModule(relPath) {
  const fullPath = path.join(projectRoot, relPath);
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
  return require(outPath);
}

compileModule("src/engine/types.ts");
compileModule("src/gameModes.ts");
compileModule("src/ChessEngine.ts");
const { normalizeTranscript, parseVoiceToMove } = compileModule("src/nlp.ts");
const { parseControl, parseMenuCommand, confirmation } = compileModule("src/handsFreeCommands.ts");
const { parseAssistance, answerAssistance } = compileModule("src/voiceAssistance.ts");
const { parseCoach, explainMove } = compileModule("src/beginnerCoach.ts");
const {
  computeRms,
  createAdaptiveVad,
  buildAudioConstraints,
  selectSupportedMimeType,
  extensionForMime,
} = compileModule("src/audioVad.ts");

process.on("exit", () => {
  try {
    fs.rmSync(outDir, { recursive: true, force: true });
  } catch {
    // Ignore temp cleanup failure.
  }
});

describe("NLP coordinate normalization ('to' vs '2' regression)", () => {
  it("preserves 'to' as a preposition in file-to-square moves", () => {
    assert.equal(normalizeTranscript("e to e5"), "e to e5");
    assert.equal(normalizeTranscript("a to a4"), "a to a4");
    assert.equal(normalizeTranscript("knight from g to f3"), "knight from g to f3");
    assert.equal(normalizeTranscript("bishop from c to d5"), "bishop from c to d5");
  });

  it("still recovers spoken rank '2' heard as 'to' when unambiguous", () => {
    assert.equal(normalizeTranscript("pawn to e to"), "pawn to e2");
    assert.equal(normalizeTranscript("what is on e to"), "what is on e2");
    assert.equal(normalizeTranscript("e to to e4"), "e2 to e4");
    assert.equal(normalizeTranscript("b to takes c3"), "b2 takes c3");
  });

  it("executes 'e to e5' for a pawn on e4 instead of corrupting to e2 e5", () => {
    const game = new Chess();
    game.move("e4");
    game.move("e6");
    const res = parseVoiceToMove("e to e5", game);
    assert.equal(res.action, "move");
    assert.equal(res.parsedMove.from, "e4");
    assert.equal(res.parsedMove.to, "e5");
  });

  it("matches 'e to e4' from the starting position", () => {
    const game = new Chess();
    const res = parseVoiceToMove("e to e4", game);
    assert.equal(res.action, "move");
    assert.equal(res.parsedMove.san, "e4");
  });

  it("supports file-disambiguated knight moves with 'from <file> to <sq>'", () => {
    const game = new Chess("4k3/8/8/8/8/8/8/1N2K1N1 w - - 0 1");
    // Both b1 and g1 knights cannot reach d2? Actually b1->d2 yes, g1->d2 no; try f3? Use c3 vs g3 -> e2!
    const disamb = new Chess("4k3/8/8/8/8/2N3N1/8/4K3 w - - 0 1");
    const ambig = parseVoiceToMove("knight to e2", disamb);
    assert.equal(ambig.action, "ambiguous");
    assert.equal(ambig.ambiguousMoves.length, 2);

    const exact = parseVoiceToMove("knight from g to e2", disamb);
    assert.equal(exact.action, "move");
    assert.equal(exact.parsedMove.from, "g3");
    assert.equal(exact.parsedMove.to, "e2");
  });
});

describe("NLP natural chess synonyms", () => {
  it("normalizes horse/horses/horsey to knight", () => {
    const game = new Chess();
    for (const phrase of [
      "horse to f3",
      "move my horse to f3",
      "put the horse onto f3",
      "horsey to f3",
    ]) {
      const res = parseVoiceToMove(phrase, game);
      assert.equal(res.action, "move", `Failed for phrase: ${phrase}`);
      assert.equal(res.parsedMove.san, "Nf3");
    }
  });

  it("supports horse captures and horse promotion", () => {
    const capGame = new Chess("4k3/8/8/4p3/8/5N2/8/4K3 w - - 0 1");
    const cap = parseVoiceToMove("horse takes e5", capGame);
    assert.equal(cap.action, "move");
    assert.equal(cap.parsedMove.san, "Nxe5");

    const promoGame = new Chess("4k3/P7/8/8/8/8/8/4K3 w - - 0 1");
    const promo = parseVoiceToMove("promote pawn to horse", promoGame);
    assert.equal(promo.action, "move");
    assert.equal(promo.parsedMove.promotion, "n");
  });

  it("supports castling variations with politeness prefixes", () => {
    const game = new Chess("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
    for (const phrase of [
      "please castle king size",
      "short castling",
      "castling kingside",
      "kingside castle",
    ]) {
      const res = parseVoiceToMove(phrase, game);
      assert.equal(res.action, "move", `Failed for phrase: ${phrase}`);
      assert.equal(res.parsedMove.san, "O-O");
    }

    for (const phrase of [
      "castle queen side",
      "long castling",
      "castling queenside",
      "please castle queen size",
    ]) {
      const res = parseVoiceToMove(phrase, game);
      assert.equal(res.action, "move", `Failed for phrase: ${phrase}`);
      assert.equal(res.parsedMove.san, "O-O-O");
    }
  });

  it("supports en passant natural phrasing", () => {
    const game = new Chess("4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1");
    game.move("d5");
    const res = parseVoiceToMove("en passant", game);
    assert.equal(res.action, "move");
    assert.equal(res.parsedMove.from, "e5");
    assert.equal(res.parsedMove.to, "d6");
    assert.ok(res.parsedMove.flags.includes("e"));
  });
});

describe("NLP safety invariants (legality, ambiguity, destructive commands)", () => {
  it("never executes illegal moves", () => {
    const game = new Chess();
    const res = parseVoiceToMove("rook to e4", game);
    assert.equal(res.action, "error");
  });

  it("never triggers destructive global commands from substrings", () => {
    const game = new Chess();
    const res = parseVoiceToMove("i do not want to undo", game);
    assert.equal(res.action, "error");
  });

  it("preserves exact ambiguity when two same-file knights can reach a square", () => {
    const game = new Chess("4k3/8/8/4N3/8/8/8/4N2K w - - 0 1");
    // Both e1 and e5 knights can reach c2? e1->c2 (yes), e5->c2 (no); use f3 -> d2/d4? Use c4 -> e3/e5? Use d1 & d5 -> f2? e3?
    const both = new Chess("4k3/8/8/2N5/8/2N5/8/4K3 w - - 0 1");
    const res = parseVoiceToMove("knight from c to e4", both);
    assert.equal(res.action, "ambiguous");
    assert.equal(res.ambiguousMoves.length, 2);
  });

  it("reports helpful errors when castling is illegal in check", () => {
    const game = new Chess("4r2k/8/8/8/8/8/8/R3K2R w KQ - 0 1");
    const res = parseVoiceToMove("castle kingside", game);
    assert.equal(res.action, "error");
    assert.match(res.errorReason, /in check/i);
  });
});

describe("Adaptive VAD & audio helpers", () => {
  it("computes normalized RMS correctly", () => {
    assert.equal(computeRms([128, 128, 128, 128]), 0);
    assert.ok(Math.abs(computeRms([192, 64, 192, 64]) - 0.5) < 0.001);
  });

  it("rejects brief keyboard-tap transients and steady laptop fan noise", () => {
    const vad = createAdaptiveVad(0, 0.008);
    let t = 0;

    // 1.5s of steady laptop fan noise (~0.011 RMS)
    for (let i = 0; i < 30; i++) {
      t += 50;
      const s = vad.step(0.011, t);
      assert.equal(s.hasSpeech, false);
    }

    // Single 50ms keyboard tap spike
    t += 50;
    const spike = vad.step(0.09, t);
    assert.equal(spike.speaking, false);
    assert.equal(spike.hasSpeech, false);

    // Returns to fan noise
    t += 50;
    const calm = vad.step(0.011, t);
    assert.equal(calm.hasSpeech, false);
  });

  it("detects sustained speech and stops after trailing silence", () => {
    const vad = createAdaptiveVad(0, 0.006);
    let t = 0;
    let last;

    // 500ms of clear speech
    for (let i = 0; i < 10; i++) {
      t += 50;
      last = vad.step(0.08, t);
    }
    assert.equal(last.speaking, true);
    assert.equal(last.hasSpeech, true);
    assert.equal(last.shouldStop, false);

    // 1100ms of trailing silence should trigger end_silence stop
    for (let i = 0; i < 22; i++) {
      t += 50;
      last = vad.step(0.005, t);
    }
    assert.equal(last.shouldStop, true);
    assert.equal(last.stopReason, "end_silence");
    assert.equal(last.hasSpeech, true);
  });

  it("builds browser-supported audio constraints safely", () => {
    const full = buildAudioConstraints({
      channelCount: true,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    });
    assert.deepEqual(full, {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    });

    const partial = buildAudioConstraints({
      echoCancellation: true,
      noiseSuppression: false,
    });
    assert.deepEqual(partial, { echoCancellation: true });
  });

  it("selects supported MediaRecorder MIME types and safe extensions", () => {
    assert.equal(
      selectSupportedMimeType((m) => m === "audio/mp4"),
      "audio/mp4"
    );
    assert.equal(selectSupportedMimeType(() => false), "");
    assert.equal(extensionForMime("audio/webm;codecs=opus"), "webm");
    assert.equal(extensionForMime("audio/ogg;codecs=opus"), "ogg");
    assert.equal(extensionForMime("audio/mp4"), "m4a");
  });
});

describe("Mode commands, accessibility assistance & beginner coach regressions", () => {
  it("parses exact hands-free menu, control, and confirmation commands", () => {
    assert.deepEqual(parseMenuCommand("option one"), { kind: "select", mode: "visually-impaired" });
    assert.deepEqual(parseMenuCommand("open beginner mode"), { kind: "select", mode: "beginner" });
    assert.equal(parseControl("please pause game"), "pause");
    assert.equal(parseControl("play against computer"), "computer");
    assert.equal(parseControl("I want to undo later"), null);
    assert.equal(confirmation("yes please"), "yes");
    assert.equal(confirmation("cancel command"), "no");
    assert.equal(confirmation("maybe yes"), null);
  });

  it("answers read-only visually impaired queries accurately", () => {
    const game = new Chess();
    const sqQuery = parseAssistance("what is on e to");
    assert.deepEqual(sqQuery, { kind: "square", square: "e2" });
    assert.match(answerAssistance(game, sqQuery, "w"), /White pawn/i);

    const legalQuery = parseAssistance("legal moves from g1");
    assert.match(answerAssistance(game, legalQuery, "w"), /f 3|h 3/i);
  });

  it("parses beginner coach commands and produces factual move explanations", () => {
    assert.deepEqual(parseCoach("hard"), { kind: "difficulty", difficulty: "hard" });
    assert.deepEqual(parseCoach("give me a hint"), { kind: "hint" });
    const game = new Chess();
    const move = game.move("e4");
    const text = explainMove(game, move);
    assert.match(text, /e4/);
    assert.match(text, /central square/i);
  });
});
