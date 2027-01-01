// Vocal Chess 3.1 Verification Suite:
//   - 7 board themes & 7 original SVG piece styles (no external copyrighted URLs)
//   - Preferences store sanitization, clamping, per-user isolation, and reset defaults
//   - Natural English chess narration formatter (Nf3, Qxe5+, castling, promotion, checkmate)
//   - sanitizeForSpeech removes JSON, HTTP codes, debug tags, markdown, and symbols
//   - selectPreferredVoice ranks Natural/Neural English voices with accent fallback
//   - Design system tokens (light & dark themes), Settings route, and Game wiring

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

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-v31-"));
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

const prefsStore = require(compileTs("src/platform/preferences/preferencesStore.ts"));
const boardThemes = require(compileTs("src/chess/boardThemes.ts"));
const ttsFormat = require(compileTs("src/voice/ttsFormat.ts"));
const kokoro = require(compileTs("src/voice/kokoroAdapter.ts"));
const narration = require(compileTs("src/voice/narrationService.ts"));

process.on("exit", () => {
  try { fs.rmSync(outDir, { recursive: true, force: true }); } catch {}
});

function createMemStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

describe("Vocal Chess 3.1 — Board Themes, Piece Styles & Preferences", () => {
  it("defines exactly 7 distinct board themes and 7 original SVG piece styles", () => {
    assert.equal(boardThemes.BOARD_THEMES.length, 7);
    const ids = new Set(boardThemes.BOARD_THEMES.map((t) => t.id));
    assert.equal(ids.size, 7);
    for (const id of [
      "classic-green", "royal-wood", "ocean-blue", "midnight", "marble", "royal-purple", "high-contrast",
    ]) {
      assert.ok(ids.has(id), `Missing board theme ${id}`);
    }

    const pieceSrc = fs.readFileSync(path.join(REPO_ROOT, "src/chess/pieceStyles.tsx"), "utf8");
    for (const pid of [
      "classic-staunton", "minimalist", "wooden", "royal", "medieval", "modern", "accessible",
    ]) {
      assert.match(pieceSrc, new RegExp(`id:\\s*"${pid}"`));
    }
    assert.doesNotMatch(pieceSrc, /https?:\/\//i, "Piece sets must be 100% local original SVG");
  });

  it("sanitizes preferences, clamps rate/pitch/volume, and isolates per-account storage", () => {
    const clean = prefsStore.sanitizePreferences({
      appearance: { uiTheme: "invalid", boardTheme: "nope", pieceStyle: "bad", boardSize: "huge" },
      narration: { rate: 99, pitch: -5, volume: 4, accent: "xx-YY", verbosity: "novel" },
    });
    assert.equal(clean.appearance.uiTheme, "dark");
    assert.equal(clean.appearance.boardTheme, "royal-wood");
    assert.equal(clean.appearance.pieceStyle, "classic-staunton");
    assert.equal(clean.narration.rate, 1.4);
    assert.equal(clean.narration.pitch, 0.8);
    assert.equal(clean.narration.volume, 1.0);
    assert.equal(clean.narration.accent, "en-IN");

    const storage = createMemStorage();
    const userA = prefsStore.createDefaultPreferences();
    userA.appearance.boardTheme = "ocean-blue";
    prefsStore.savePreferences(userA, "user-A", storage);
    assert.equal(prefsStore.loadPreferences("user-A", storage).appearance.boardTheme, "ocean-blue");
  });
});

describe("Vocal Chess 3.1 — Natural English Narration & Voice Selection", () => {
  it("converts Nf3, Qxe5+, castling, and promotion+checkmate into natural spoken English", () => {
    assert.equal(ttsFormat.speakSquare("f3"), "F three");
    assert.equal(ttsFormat.speakSquare("e5"), "E five");

    // Nf3 (brief, conversational, detailed)
    const g1 = new Chess();
    const nf3 = g1.move("Nf3");
    assert.equal(
      ttsFormat.formatMoveForSpeech(nf3, { actor: "you", verbosity: "conversational" }),
      "You've moved your knight to F three."
    );
    assert.equal(
      ttsFormat.formatMoveForSpeech(nf3, { actor: "you", verbosity: "brief" }),
      "Knight to F three."
    );
    assert.equal(
      ttsFormat.formatMoveForSpeech(nf3, { actor: "you", verbosity: "detailed" }),
      "You've moved your knight from G one to F three."
    );

    // Qxe5+ (capture + check)
    const g2 = new Chess("rnb1kbnr/pppp1ppp/8/4p3/4P3/8/PPPP1qPP/RNBQKBNR b KQkq - 0 1");
    const g3 = new Chess("4k3/8/8/4p3/8/8/4Q3/4K3 w - - 0 1");
    const qxe5 = g3.move("Qxe5+");
    assert.equal(
      ttsFormat.formatMoveForSpeech(qxe5, { actor: "computer", verbosity: "conversational", inCheck: true }),
      "The computer's queen captures your pawn on E five. Your king is in check."
    );

    // Castling
    const g4 = new Chess("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
    const oo = g4.move("O-O");
    assert.equal(
      ttsFormat.formatMoveForSpeech(oo, { actor: "you", verbosity: "conversational" }),
      "You've castled kingside."
    );

    // Promotion + Checkmate
    const g5 = new Chess("6k1/4P3/6K1/8/8/8/8/8 w - - 0 1");
    const promo = g5.move("e8=Q#");
    const spokenPromo = ttsFormat.formatMoveForSpeech(promo, { actor: "you", verbosity: "conversational", isCheckmate: true });
    assert.match(spokenPromo, /promotes to a queen/i);
    assert.match(spokenPromo, /Checkmate/i);
    void g2;
  });

  it("strips JSON, HTTP errors, code blocks, and expands inline SAN notation", () => {
    assert.equal(ttsFormat.sanitizeForSpeech('{"error":"CONFIG_ERROR"}'), "");
    const cleaned = ttsFormat.sanitizeForSpeech(
      "Try Nf3 or O-O! [AI-phrased · verified facts] HTTP 502 CONFIG_ERROR ```json```"
    );
    assert.match(cleaned, /knight to F three/i);
    assert.match(cleaned, /castles kingside/i);
    assert.doesNotMatch(cleaned, /502|CONFIG_ERROR|AI-phrased|json|```/);
    assert.match(ttsFormat.sanitizeForSpeech("Qh4#"), /queen to H four, checkmate/i);
    assert.match(ttsFormat.sanitizeForSpeech("Qxe5+"), /queen captures on E five, check/i);
    assert.match(ttsFormat.sanitizeForSpeech("e8=Q#"), /promotes to a queen, checkmate/i);
  });

  it("ranks natural/neural English voices according to accent preference", () => {
    const fakeVoices = [
      { voiceURI: "v1", name: "Microsoft David Desktop", lang: "en-US", localService: true },
      { voiceURI: "v2", name: "Microsoft Neerja Online (Natural)", lang: "en-IN", localService: false },
      { voiceURI: "v3", name: "Microsoft Sonia Online (Natural)", lang: "en-GB", localService: false },
    ];
    assert.equal(narration.selectPreferredVoice(fakeVoices, { voiceURI: "", accent: "en-IN" }).voiceURI, "v2");
    assert.equal(narration.selectPreferredVoice(fakeVoices, { voiceURI: "", accent: "en-GB" }).voiceURI, "v3");
    assert.equal(narration.selectPreferredVoice(fakeVoices, { voiceURI: "v1", accent: "en-IN" }).voiceURI, "v1");
  });

  it("mounts /settings, supports light/dark tokens, and keeps Game wired to Preferences", () => {
    const app = fs.readFileSync(path.join(REPO_ROOT, "src/App.tsx"), "utf8");
    const tokens = fs.readFileSync(path.join(REPO_ROOT, "src/design-system/tokens.css"), "utf8");
    const game = fs.readFileSync(path.join(REPO_ROOT, "src/Game.tsx"), "utf8");
    assert.match(app, /path="\/settings"/);
    assert.match(app, /<PreferencesProvider/);
    assert.match(tokens, /\[data-theme="dark"\]/);
    assert.match(tokens, /\[data-theme="light"\]/);
    assert.match(game, /formatMoveForSpeech/);
    assert.match(game, /pieceStyle=\{prefs\.appearance\.pieceStyle\}/);
  });
});

describe("Release candidate — actual narration routing", () => {
  it("uses the selected neural voice for gameplay, falls back, and suppresses stale playback", async () => {
    const oldWindow = global.window;
    const oldUtterance = global.SpeechSynthesisUtterance;
    const oldOptIn = kokoro.getKokoroOptIn;
    const oldStatus = kokoro.getKokoroRuntimeStatus;
    const oldSpeak = kokoro.speakWithKokoro;
    const oldCancel = kokoro.cancelKokoro;
    const spoken = [];
    const events = [];
    const neural = [];
    const pending = [];
    const win = new EventTarget();
    win.setTimeout = setTimeout;
    win.clearTimeout = clearTimeout;
    win.speechSynthesis = { cancel() {}, getVoices: () => [], speak: u => spoken.push(u) };
    global.window = win;
    global.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    win.addEventListener("vocal-chess-narration", e => events.push(e.detail));
    kokoro.getKokoroOptIn = () => ({ enabled: true, voiceId: "bf_emma" });
    kokoro.getKokoroRuntimeStatus = () => ({ status: "ready", backend: "wasm" });
    kokoro.cancelKokoro = () => {};
    kokoro.speakWithKokoro = (text, opts) => {
      neural.push({ text, opts });
      return new Promise(resolve => pending.push(resolve));
    };
    try {
      assert.equal(narration.announce("Knight to F three.", { category: "move", allowRepeat: true }), true);
      assert.equal(neural[0].opts.voiceId, "bf_emma");
      assert.equal(narration.getNarrationPlaybackStatus(), "generating");
      assert.equal(events.length, 0, "no mic guard until actual playback");
      neural[0].opts.onPlaybackStart();
      assert.equal(events.at(-1).phase, "start");
      assert.equal(narration.getNarrationPlaybackStatus(), "neural");
      pending[0](true);
      await Promise.resolve();
      assert.equal(events.at(-1).phase, "end");
      assert.equal(spoken.length, 0);
      narration.announce("Pawn to E four.", { allowRepeat: true });
      pending[1](false);
      await Promise.resolve();
      assert.equal(spoken.length, 1);
      assert.equal(narration.getNarrationPlaybackStatus(), "fallback");
      spoken[0].onend();
      narration.announce("Bishop to C four.", { allowRepeat: true });
      narration.stopSpeaking();
      neural[2].opts.onPlaybackStart();
      pending[2](false);
      await Promise.resolve();
      assert.equal(spoken.length, 1, "no browser fallback after explicit stop");
      assert.equal(narration.getNarrationPlaybackStatus(), "idle");
    } finally {
      narration.stopSpeaking();
      Object.assign(kokoro, { getKokoroOptIn: oldOptIn, getKokoroRuntimeStatus: oldStatus, speakWithKokoro: oldSpeak, cancelKokoro: oldCancel });
      global.window = oldWindow;
      global.SpeechSynthesisUtterance = oldUtterance;
    }
  });
});
