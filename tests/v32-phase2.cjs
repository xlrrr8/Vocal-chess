// Vocal Chess 3.2 Phase 2 Verification Suite:
//   - Live Stockfish evalGauge logistic curve (cp / mate / null)
//   - Opt-in Piper neural TTS adapter (zero auto-download, graceful fallback)
//   - Refined studio-lit SVG piece styles (7 distinct sets, gradients, zero external URLs)
//   - Hybrid Atelier + Instrument + Sanctuary gameplay workspace wiring & zero static demo values
//   - Light/dark tokens, responsive breakpoints, Piper evaluation docs, Fast Refresh hygiene

const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { describe, it } = require("node:test");
const ts = require("typescript");

const REPO_ROOT = path.resolve(__dirname, "..");
process.env.NODE_PATH = [path.join(REPO_ROOT, "node_modules"), process.env.NODE_PATH || ""]
  .filter(Boolean)
  .join(path.delimiter);
Module._initPaths();

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-v32-"));
function compileTs(relPath) {
  const fullPath = path.join(REPO_ROOT, relPath);
  const source = fs
    .readFileSync(fullPath, "utf8")
    .replace(/typeof import\.meta !== "undefined"/g, "false")
    .replace(/import\.meta/g, "({ env: {} })");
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

const evalGauge = require(compileTs("src/engine/evalGauge.ts"));
const piper = require(compileTs("src/voice/piperAdapter.ts"));

process.on("exit", () => {
  try { fs.rmSync(outDir, { recursive: true, force: true }); } catch {}
});

describe("Vocal Chess 3.2 Phase 2 — Eval Gauge & Piper Adapter", () => {
  it("maps centipawn, mate, and null scores cleanly onto the vertical evaluation bar", () => {
    assert.equal(evalGauge.scoreToWhiteEvalPercent(null), 50);
    assert.equal(evalGauge.scoreToWhiteEvalPercent(undefined), 50);
    assert.equal(evalGauge.scoreToWhiteEvalPercent({ type: "cp", value: 0 }), 50);

    const plus300 = evalGauge.scoreToWhiteEvalPercent({ type: "cp", value: 300 });
    const minus300 = evalGauge.scoreToWhiteEvalPercent({ type: "cp", value: -300 });
    assert.ok(plus300 > 70 && plus300 < 82, `Expected +300cp near 75%, got ${plus300}`);
    assert.ok(minus300 > 18 && minus300 < 30, `Expected -300cp near 25%, got ${minus300}`);
    assert.ok(Math.abs((plus300 + minus300) - 100) < 0.2, "Curve should be symmetric");

    assert.equal(evalGauge.scoreToWhiteEvalPercent({ type: "mate", value: 3 }), 100);
    assert.equal(evalGauge.scoreToWhiteEvalPercent({ type: "mate", value: -2 }), 0);
    assert.equal(evalGauge.scoreToWhiteEvalPercent({ type: "mate", value: 0 }), 50);

    // Clamping extremes
    assert.equal(evalGauge.scoreToWhiteEvalPercent({ type: "cp", value: 5000 }), 96);
    assert.equal(evalGauge.scoreToWhiteEvalPercent({ type: "cp", value: -5000 }), 4);
  });

  it("probes optional Piper TTS cleanly and always falls back safely to browser speech", async () => {
    assert.ok(piper.PIPER_CANDIDATE_VOICES.length >= 2);
    for (const v of piper.PIPER_CANDIDATE_VOICES) {
      assert.ok(v.approxDownloadMb > 0 && v.approxRamMb > 0);
      assert.match(v.license, /MIT/i);
    }

    const noEp = await piper.probePiperAvailability("");
    assert.equal(noEp.status, "unavailable-fallback-browser");
    assert.equal(noEp.endpointConfigured, false);

    const origFetch = global.fetch;
    try {
      global.fetch = async () => ({ ok: true, status: 200 });
      const okRes = await piper.probePiperAvailability("http://127.0.0.1:5000");
      assert.equal(okRes.status, "available");
      assert.equal(okRes.endpointConfigured, true);

      global.fetch = async () => ({ ok: false, status: 503 });
      const errRes = await piper.probePiperAvailability("http://127.0.0.1:5000");
      assert.equal(errRes.status, "unavailable-fallback-browser");
      assert.match(errRes.reason, /503/);

      global.fetch = async () => { throw new Error("ECONNREFUSED"); };
      const downRes = await piper.probePiperAvailability("http://127.0.0.1:5000");
      assert.equal(downRes.status, "unavailable-fallback-browser");
    } finally {
      global.fetch = origFetch;
    }
  });
});

describe("Vocal Chess 3.2 Phase 2 — Studio Pieces, Live Workspace & Hygiene", () => {
  it("provides 7 studio-lit inline SVG piece styles with gradients and zero external assets", () => {
    const pieceSrc = fs.readFileSync(path.join(REPO_ROOT, "src/chess/pieceStyles.tsx"), "utf8");
    for (const id of [
      "classic-staunton", "minimalist", "wooden", "royal", "medieval", "modern", "accessible",
    ]) {
      assert.match(pieceSrc, new RegExp(`id:\\s*"${id}"`), `Missing piece style ${id}`);
    }
    assert.match(pieceSrc, /linearGradient/);
    assert.doesNotMatch(pieceSrc, /https?:\/\//i);
  });

  it("wires live Stockfish eval/MultiPV into hybrid Game.tsx with zero hardcoded prototype values", () => {
    const gameSrc = fs.readFileSync(path.join(REPO_ROOT, "src/Game.tsx"), "utf8");
    assert.match(gameSrc, /v32-shell/);
    assert.match(gameSrc, /v32-icon-rail/);
    assert.match(gameSrc, /v32-ribbon/);
    assert.match(gameSrc, /v32-eval-bar/);
    assert.match(gameSrc, /v32-sanctuary-voice/);
    assert.match(gameSrc, /v32-eval-lines/);
    assert.match(gameSrc, /requestLiveEval/);
    assert.match(gameSrc, /scoreToWhiteEvalPercent/);
    assert.match(gameSrc, /liveEvalFen === fen/);
    // Zero static demonstration strings from Phase 1 prototypes
    assert.doesNotMatch(gameSrc, /Ruy Lopez/i);
    assert.doesNotMatch(gameSrc, /\+0\.6/);
    assert.doesNotMatch(gameSrc, /\bBa4\b/);
    // Avoid duplicating exact "Stockfish WASM" badge (keeps Playwright strict locator unique)
    const exactSfMatches = gameSrc.match(/>\s*\{ENGINE_BACKEND_LABELS\[engineBackend\]\}\s*</g) || [];
    assert.equal(exactSfMatches.length, 1, "Expected exactly 1 standalone engine backend badge");
  });

  it("ships hybrid light/dark tokens, responsive rules, Piper docs, and Fast Refresh hygiene", () => {
    const css = fs.readFileSync(path.join(REPO_ROOT, "src/design-system/v32-workspace.css"), "utf8");
    assert.match(css, /\[data-theme="dark"\]/);
    assert.match(css, /\[data-theme="light"\]/);
    assert.match(css, /max-width:\s*1180px/);
    assert.match(css, /max-width:\s*820px/);
    assert.match(css, /max-width:\s*640px/);
    assert.match(css, /tabular-nums/);

    const mainSrc = fs.readFileSync(path.join(REPO_ROOT, "src/main.tsx"), "utf8");
    assert.match(mainSrc, /v32-workspace\.css/);

    const docPath = path.join(REPO_ROOT, "docs/PIPER_TTS_EVALUATION.md");
    assert.ok(fs.existsSync(docPath), "Missing docs/PIPER_TTS_EVALUATION.md");
    const doc = fs.readFileSync(docPath, "utf8");
    assert.match(doc, /MIT/i);
    assert.match(doc, /63\s*MB/i);

    const vcSrc = fs.readFileSync(path.join(REPO_ROOT, "src/VoiceController.tsx"), "utf8");
    assert.doesNotMatch(vcSrc, /^export\s+(?!default\b)/m, "VoiceController.tsx must stay default-only export");
  });
});
