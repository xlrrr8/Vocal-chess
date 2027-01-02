// Vocal Chess 4.0 — Final Factual Grounding & Board Geometry Regression Suite
// Tests exact defenders, attackers, open/half-open files, hypothetical distinction,
// rejection of false LLM claims, and separated provenance labels.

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

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-v47-"));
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
  "src/engine/types.ts",
  "src/engine/tactics.ts",
  "src/agents/core/types.ts",
  "src/agents/core/modelProvider.ts",
  "src/agents/core/promptGuard.ts",
  "src/agents/core/providers.ts",
  "src/agents/chess/boardFacts.ts",
  "src/agents/chess/factVerifier.ts",
  "src/agents/chess/hybridIntelligence.ts",
];
for (const f of files) compileTs(f);

const {
  getSquareGeometry,
  computeOpenFiles,
  buildStructuredFactsForPrompt,
  isHypotheticalQuery,
} = require(path.join(outDir, "src/agents/chess/boardFacts.js"));
const { ChessFactVerifier } = require(path.join(outDir, "src/agents/chess/factVerifier.js"));
const { enhanceWithOptionalModel } = require(path.join(outDir, "src/agents/chess/hybridIntelligence.js"));
const { HybridModelService } = require(path.join(outDir, "src/agents/core/providers.js"));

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

function fakeResponse(text, groundedFacts = []) {
  return {
    ok: true,
    agentId: "coaching-agent",
    intentKind: "semantic_question",
    text,
    groundedFacts,
    mutatesState: false,
    requiresConfirmation: false,
    stale: false,
    cancelled: false,
  };
}

describe("Exact Board Geometry, Defenders & Open Files", () => {
  it("computes exact attackers, defenders, and open/half-open files from chess.js", () => {
    const g = new Chess();
    g.loadPgn("1. e4 e5 2. Nf3 Nc6 3. Bc4");
    const e5 = getSquareGeometry(g, "e5");
    assert.ok(e5.enemyAttackers.includes("f3"));
    assert.ok(e5.defenders.includes("c6"));
    assert.equal(e5.isHanging, false);

    const f7 = getSquareGeometry(g, "f7");
    assert.ok(f7.enemyAttackers.includes("c4"));
    assert.ok(f7.defenders.includes("e8"));

    const e4 = getSquareGeometry(g, "e4");
    assert.equal(e4.enemyAttackers.length, 0);

    const files1 = computeOpenFiles(g);
    assert.equal(files1.openFiles.includes("e"), false);

    // After 1. e4 e5 2. d4 exd4 3. Qxd4: d-file is half-open for White (no White d-pawn)
    const g2 = new Chess();
    g2.loadPgn("1. e4 e5 2. d4 exd4 3. Qxd4");
    const files2 = computeOpenFiles(g2);
    assert.equal(files2.openFiles.includes("d"), false);
    assert.ok(files2.halfOpenFiles.white.includes("d"));

    // Mentioned square f7 must appear in structured facts with exact defenders/attackers
    const facts = buildStructuredFactsForPrompt(makeSnap("1. e4 e5 2. Nf3 Nc6 3. Bc4"), "Is f7 defended?");
    assert.ok(facts.some((f) => f.includes("Square f7:") && f.includes("defenders: e8") && f.includes("enemy attackers: c4")));
    assert.ok(facts.some((f) => f.includes("CURRENT board state")));
  });

  it("distinguishes hypothetical queries from current board assertions", () => {
    assert.equal(isHypotheticalQuery("What if I move my queen to h5?"), true);
    assert.equal(isHypotheticalQuery("If I grab the e5 pawn, would Black counterattack?"), true);
    assert.equal(isHypotheticalQuery("Is my bishop on c4 defending f7 right now?"), false);
  });
});

describe("ChessFactVerifier — Blocking False Defender, Attack & Open-File Claims", () => {
  const verifier = new ChessFactVerifier();
  const snap = makeSnap("1. e4 e5 2. Nf3 Nc6 3. Bc4");

  it("rejects false defender claims, false attack claims, false hanging claims, and false open-file claims", () => {
    const falseDefender = verifier.verify(fakeResponse("Your bishop on c4 defends e4."), snap);
    assert.equal(falseDefender.valid, false);
    assert.match(falseDefender.issues[0], /defends e4/i);

    const falseAttack = verifier.verify(fakeResponse("Your queen on h5 attacks f7."), snap);
    assert.equal(falseAttack.valid, false);

    const falseUndefended = verifier.verify(fakeResponse("The knight on c6 is undefended."), snap);
    assert.equal(falseUndefended.valid, false);
    assert.match(falseUndefended.issues[0], /defended by/i);

    const falseHanging = verifier.verify(fakeResponse("The pawn on e4 is hanging."), snap);
    assert.equal(falseHanging.valid, false);
    assert.match(falseHanging.issues[0], /no enemy piece attacks/i);

    const falseOpenFile = verifier.verify(fakeResponse("The e-file is open so bring your rook there."), snap);
    assert.equal(falseOpenFile.valid, false);
    assert.match(falseOpenFile.issues[0], /e-file is open/i);
  });

  it("accepts truthful geometry claims and explicitly hypothetical sentences", () => {
    const ok1 = verifier.verify(fakeResponse("Your knight on f3 attacks e5."), snap);
    assert.equal(ok1.valid, true);

    const ok2 = verifier.verify(fakeResponse("The bishop on c4 targets f7."), snap);
    assert.equal(ok2.valid, true);

    const okHyp = verifier.verify(fakeResponse("If you played Ng5, it would attack f7."), snap, { allowHypothetical: true });
    assert.equal(okHyp.valid, true);

    // Illegal hypothetical move (white knight blocks d1-h5 on f3!) is STILL rejected!
    const badHyp = verifier.verify(fakeResponse("If you played Qh5, it would attack f7."), snap, { allowHypothetical: true });
    assert.equal(badHyp.valid, false);
  });

  it("rejects lying LLM responses in enhanceWithOptionalModel and falls back cleanly", async () => {
    const lyingModel = {
      id: "mock-lying-groq",
      label: "Mock Groq",
      locality: "remote-proxy",
      capabilities: { structuredJson: true, intentClassification: true, groundedNarration: true, maxContextChars: 2000 },
      isAvailable: async () => true,
      getStatus: () => ({ id: "mock-lying-groq", label: "Mock Groq", locality: "remote-proxy", available: true, enabled: true, cooldownSeconds: 0, remainingToday: 79 }),
      generate: async () => ({
        ok: true,
        text: "Your bishop on c4 defends e4 and the e-file is open.",
        modelId: "openai/gpt-oss-20b",
        locality: "remote-proxy",
        latencyMs: 250,
      }),
    };
    const hybrid = new HybridModelService(lyingModel);
    hybrid.setMode("hybrid");

    const enhanced = await enhanceWithOptionalModel({
      service: hybrid,
      baseResponse: fakeResponse("Deterministic safe fallback answer.", ["Turn: White."]),
      userInput: "How safe is e4?",
      state: snap,
    });
    assert.equal(enhanced.provenance, "deterministic");
    assert.equal(enhanced.text, "Deterministic safe fallback answer.");
    assert.match(enhanced.fallbackReason || "", /Fact check rejected ungrounded claim/i);
  });

  it("separates AI guidance from verified board facts in provenance labels & returns token usage", () => {
    const assistantSrc = fs.readFileSync(path.join(REPO_ROOT, "src/pages/AssistantPage.tsx"), "utf8");
    const gameSrc = fs.readFileSync(path.join(REPO_ROOT, "src/Game.tsx"), "utf8");
    const cfSrc = fs.readFileSync(path.join(REPO_ROOT, "functions/api/coach.ts"), "utf8");

    assert.match(assistantSrc, /AI guidance \(.*\) · Checked vs board facts/);
    assert.match(assistantSrc, /Verified board facts \(chess\.js\):/);
    assert.match(gameSrc, /AI guidance \(.*\) · checked vs board facts/);
    assert.match(gameSrc, /Verified board facts \(chess\.js\):/);
    assert.match(cfSrc, /reasoningTokens/);
    assert.match(cfSrc, /promptTokens/);
    assert.match(cfSrc, /retried:\s*!usedJsonFormat/);
  });

  it("REGRESSION (1. e4 c5): catches Unicode non-breaking hyphen 'open d\\u2011file', variants, and invented eval scores", async () => {
    const sicilian = makeSnap("1. e4 c5");

    // Exact live-review failing phrases (U+2011 non-breaking hyphen, U+2013 en-dash, spaces, etc.)
    const badClaims = [
      "Black can use the open d\u2011file to activate the queen.",
      "Black can pressure the open d\u2013file.",
      "Play along the open d file.",
      "Control the open file d.",
      "The d\u2011file is wide open right now.",
      "The e file is clear for a rook.",
      "Black's d-file is half-open right now.",
      "The eval is +2.4 in White's favor.",
      "Stockfish score is -1.8 here.",
    ];
    for (const claim of badClaims) {
      const check = verifier.verify(fakeResponse(claim), sicilian);
      assert.equal(check.valid, false, `Expected rejection for false claim: ${JSON.stringify(claim)}`);
    }

    // Negations and truthful claims must PASS cleanly
    assert.equal(verifier.verify(fakeResponse("The d-file is not open because pawns stand on d2 and d7."), sicilian).valid, true);
    assert.equal(verifier.verify(fakeResponse("White has no open files yet."), sicilian).valid, true);

    // End-to-end enhanceWithOptionalModel rejects 'open d\u2011file' and returns deterministic fallback
    const badSicilianModel = {
      id: "mock-groq-sicilian",
      label: "Mock Groq",
      locality: "remote-proxy",
      capabilities: { structuredJson: true, intentClassification: true, groundedNarration: true, maxContextChars: 2000 },
      isAvailable: async () => true,
      getStatus: () => ({ id: "mock-groq-sicilian", label: "Mock Groq", locality: "remote-proxy", available: true, enabled: true, cooldownSeconds: 0, remainingToday: 78 }),
      generate: async () => ({
        ok: true,
        text: "Black can use the open d\u2011file right away.",
        modelId: "openai/gpt-oss-20b",
        locality: "remote-proxy",
        latencyMs: 280,
      }),
    };
    const hybrid = new HybridModelService(badSicilianModel);
    hybrid.setMode("hybrid");
    const res = await enhanceWithOptionalModel({
      service: hybrid,
      baseResponse: fakeResponse("Safe deterministic Sicilian reply.", ["Open files (no pawns): none."]),
      userInput: "What is Black's plan?",
      state: sicilian,
    });
    assert.equal(res.provenance, "deterministic");
    assert.equal(res.text, "Safe deterministic Sicilian reply.");
    assert.match(res.fallbackReason || "", /d-file/i);

    // Valid model guidance returns separated verifiedFactsSummary
    const goodModel = {
      ...badSicilianModel,
      generate: async () => ({
        ok: true,
        text: "Develop your minor pieces and fight for central control before castling.",
        modelId: "openai/gpt-oss-20b",
        locality: "remote-proxy",
        latencyMs: 240,
      }),
    };
    const goodHybrid = new HybridModelService(goodModel);
    goodHybrid.setMode("hybrid");
    const goodRes = await enhanceWithOptionalModel({
      service: goodHybrid,
      baseResponse: fakeResponse("Base.", ["Open files (no pawns): none."]),
      userInput: "What should White focus on?",
      state: sicilian,
    });
    assert.equal(goodRes.provenance, "model-grounded");
    assert.match(goodRes.verifiedFactsSummary || "", /Open files: none/);
    assert.match(goodRes.verifiedFactsSummary || "", /White to move/);
  });
});
