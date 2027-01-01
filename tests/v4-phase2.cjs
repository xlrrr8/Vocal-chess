// Vocal Chess 4.0 Phase 2 Verification Suite:
//   - Pre-flight WebGL detection safety
//   - Account avatars, bio/study goal isolation & real Achievements (zero fabricated stats)
//   - Optional Kokoro-82M browser neural TTS adapter (Apache-2.0, opt-in disclosure, device checks)
//   - Unified navigation (duplicate top-bar controls removed), visual galleries, Homepage 3D showcase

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

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-v42-"));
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

const webglDetect = require(compileTs("src/chess3d/webglDetect.ts"));
const profileExtras = require(compileTs("src/platform/profile/userProfileExtras.ts"));
const kokoro = require(compileTs("src/voice/kokoroAdapter.ts"));
const learning = require(compileTs("src/learning/learningProfile.ts"));

process.on("exit", () => {
  try { fs.rmSync(outDir, { recursive: true, force: true }); } catch {}
});

describe("Vocal Chess 4.0 Phase 2 — WebGL Detection, Avatars, Achievements & Kokoro", () => {
  it("safely reports unsupported WebGL when document is unavailable", () => {
    const info = webglDetect.detectWebGLSupport(true);
    assert.equal(info.supported, false);
    assert.equal(info.version, "none");
    assert.ok(info.reason);
  });

  it("provides 8 chess avatars and computes honest achievements from real activity only", () => {
    assert.equal(profileExtras.CHESS_AVATARS.length, 8);
    assert.equal(new Set(profileExtras.CHESS_AVATARS.map((a) => a.id)).size, 8);

    const empty = learning.createEmptyLearningProfile();
    const zeroAch = profileExtras.computeAchievements(empty, 0);
    assert.ok(zeroAch.length >= 6);
    assert.ok(zeroAch.every((a) => !a.unlocked), "No achievement should unlock with zero activity");

    const active = {
      ...empty,
      gamesPlayed: 5,
      completedExercises: ["p1", "p2", "p3", "p4", "p5"],
      openingHabits: { e4: 2, d4: 2, Nf3: 1 },
    };
    const unlockedAch = profileExtras.computeAchievements(active, 3);
    assert.ok(unlockedAch.every((a) => a.unlocked), "All 6 achievements should unlock once criteria met");
  });

  it("exposes Apache-2.0 Kokoro-82M metadata, disclosed download size, and safe device check", () => {
    assert.equal(kokoro.KOKORO_LICENSE, "Apache-2.0");
    assert.ok(kokoro.KOKORO_ESTIMATED_MB >= 70 && kokoro.KOKORO_ESTIMATED_MB <= 120);
    assert.ok(kokoro.KOKORO_VOICE_CATALOG.length >= 5);
    const support = kokoro.checkKokoroDeviceSupport();
    assert.equal(typeof support.supported, "boolean");
    assert.ok(support.reason.length > 10);
  });
});

describe("Vocal Chess 4.0 Phase 2 — Unified Navigation, Galleries & Hygiene", () => {
  it("eliminates duplicated nav links & theme buttons from the global voice strip", () => {
    const appSrc = fs.readFileSync(path.join(REPO_ROOT, "src/App.tsx"), "utf8");
    assert.doesNotMatch(appSrc, /className="session-nav-links"/);
    assert.match(appSrc, /v4-voice-bar-actions/);
  });

  it("wires live 3D centerpiece on Homepage, visual galleries in Settings, and Kokoro opt-in card", () => {
    const homeSrc = fs.readFileSync(path.join(REPO_ROOT, "src/HomePage.tsx"), "utf8");
    const customizerSrc = fs.readFileSync(path.join(REPO_ROOT, "src/components/BoardCustomizer.tsx"), "utf8");
    const voiceSrc = fs.readFileSync(path.join(REPO_ROOT, "src/components/VoiceSettingsPanel.tsx"), "utf8");
    const dashSrc = fs.readFileSync(path.join(REPO_ROOT, "src/pages/DashboardPage.tsx"), "utf8");
    const gameSrc = fs.readFileSync(path.join(REPO_ROOT, "src/Game.tsx"), "utf8");
    const vcSrc = fs.readFileSync(path.join(REPO_ROOT, "src/VoiceController.tsx"), "utf8");

    assert.match(homeSrc, /Hero3DShowcase/);
    assert.match(homeSrc, /AppShell/);
    assert.match(customizerSrc, /BoardThemeGallery/);
    assert.match(customizerSrc, /PieceStyleGallery/);
    assert.match(customizerSrc, /detectWebGLSupport/);
    assert.match(voiceSrc, /Kokoro-82M/);
    assert.match(voiceSrc, /KOKORO_ESTIMATED_MB/);
    assert.match(dashSrc, /CHESS_AVATARS/);
    assert.match(dashSrc, /computeAchievements/);
    assert.match(gameSrc, /detectWebGLSupport/);
    assert.match(gameSrc, /BoardThemeGallery/);
    assert.doesNotMatch(vcSrc, /^export\s+(?!default\b)/m, "VoiceController.tsx must stay default-only export");

    // Verify real live narration routes through Kokoro-82M when enabled & ready (with echo-guard & fallback)
    const narrationSrc = fs.readFileSync(path.join(REPO_ROOT, "src/voice/narrationService.ts"), "utf8");
    assert.match(narrationSrc, /speakWithKokoro/);
    assert.match(narrationSrc, /isKokoroReady/);
    assert.match(narrationSrc, /speakWithBrowserFallback/);
    assert.match(narrationSrc, /vocal-chess-narration/);

    // Verify no legacy indigo chart fills or purple Auth active pills remain
    const historySrc = fs.readFileSync(path.join(REPO_ROOT, "src/pages/HistoryPage.tsx"), "utf8");
    const authSrc = fs.readFileSync(path.join(REPO_ROOT, "src/pages/AuthPage.tsx"), "utf8");
    const assistantSrc = fs.readFileSync(path.join(REPO_ROOT, "src/pages/AssistantPage.tsx"), "utf8");
    const appCss = fs.readFileSync(path.join(REPO_ROOT, "src/design-system/v4-app.css"), "utf8");
    assert.doesNotMatch(historySrc, /#6366f1/);
    assert.doesNotMatch(assistantSrc, /#a5b4fc/);
    assert.match(authSrc, /Requires Google OAuth provider/);
    assert.match(appCss, /button\[aria-selected="true"\]/);
  });
});
