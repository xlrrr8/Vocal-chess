// Vocal Chess 4.0 — 3D Engine, Procedural PBR Assets, Quality Adaptation & Wiring Tests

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

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-v4-"));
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

const cam = require(compileTs("src/chess3d/cameraPresets.ts"));
const prefsStore = require(compileTs("src/platform/preferences/preferencesStore.ts"));

process.on("exit", () => {
  try { fs.rmSync(outDir, { recursive: true, force: true }); } catch {}
});

describe("Vocal Chess 4.0 — 3D Math, Cameras & Adaptive Quality", () => {
  it("maps algebraic squares accurately onto centered 3D world coordinates", () => {
    assert.deepEqual(cam.squareToWorld("a1"), [-3.5, 3.5]);
    assert.deepEqual(cam.squareToWorld("h1"), [3.5, 3.5]);
    assert.deepEqual(cam.squareToWorld("a8"), [-3.5, -3.5]);
    assert.deepEqual(cam.squareToWorld("h8"), [3.5, -3.5]);
    assert.deepEqual(cam.squareToWorld("e4"), [0.5, 0.5]);

    assert.equal(cam.isDarkSquare("a1"), true);
    assert.equal(cam.isDarkSquare("h1"), false);
    assert.equal(cam.isDarkSquare("a8"), false);
    assert.equal(cam.isDarkSquare("h8"), true);
    assert.equal(cam.isDarkSquare("e4"), false);
  });

  it("flips camera presets cleanly for White and Black orientations", () => {
    assert.ok(cam.CAMERA_PRESETS.length >= 4);
    const wPos = cam.getPresetPositionForOrientation("classic", "w");
    const bPos = cam.getPresetPositionForOrientation("classic", "b");
    assert.equal(wPos[0], -bPos[0] || 0);
    assert.equal(wPos[1], bPos[1]);
    assert.equal(wPos[2], -bPos[2]);
    assert.ok(wPos[2] > 0, "White camera should sit at +Z");
    assert.ok(bPos[2] < 0, "Black camera should sit at -Z");

    const top = cam.getCameraPreset("top-down");
    assert.ok(top.positionWhite[1] > 10, "Top-down preset should look steeply down");
  });

  it("fits all board and piece bounds within the camera frustum at every preset, aspect and orientation", () => {
    const { PerspectiveCamera, Vector3 } = require("three");
    for (const spec of cam.CAMERA_PRESETS) {
      for (const orientation of ["w", "b"]) {
        for (const aspect of [0.35, 0.55, 0.9, 1, 1.3, 1.8, 2.5, 4]) {
          const fit = cam.getFittedCameraPreset(spec.id, orientation, aspect);
          const camera = new PerspectiveCamera(fit.fov, aspect, .2, Math.max(80, fit.distance * 2 + 15));
          camera.position.set(...fit.position);
          camera.lookAt(...fit.target);
          camera.updateMatrixWorld(true);
          for (const [half, yMin, yMax] of [[4.665, -.62, .04], [4, 0, 1.8]]) {
            for (const x of [-half, half]) for (const y of [yMin, yMax]) for (const z of [-half, half]) {
              const projected = new Vector3(x, y, z).project(camera);
              const description = `${spec.id}/${orientation}/${aspect}: ${projected.toArray()}`;
              assert.ok(Math.abs(projected.x) <= .901 && Math.abs(projected.y) <= .901, description);
              assert.ok(projected.z > -1 && projected.z < 1, description);
            }
          }
        }
      }
    }
  });

  it("resolves High, Balanced, and Lite graphics quality tiers cleanly", () => {
    const high = cam.resolveQualityTier("high");
    const bal = cam.resolveQualityTier("balanced");
    const lite = cam.resolveQualityTier("lite");
    assert.equal(high.shadows, true);
    assert.equal(high.shadowMapSize, 2048);
    assert.equal(bal.shadows, true);
    assert.equal(bal.shadowMapSize, 1024);
    assert.equal(lite.shadows, false);
    assert.equal(lite.environment, false);
    assert.deepEqual(lite.dpr, [1, 1]);
  });

  it("sanitizes and persists 2D/3D view mode, camera preset, and quality preferences", () => {
    const clean = prefsStore.sanitizePreferences({
      appearance: {
        boardViewMode: "invalid-mode",
        cameraPreset: "orbit-mars",
        graphicsQuality: "ultra-8k",
      },
    });
    assert.equal(clean.appearance.boardViewMode, "2d");
    assert.equal(clean.appearance.cameraPreset, "classic");
    assert.equal(clean.appearance.graphicsQuality, "auto");

    const valid = prefsStore.sanitizePreferences({
      appearance: {
        boardViewMode: "3d",
        cameraPreset: "top-down",
        graphicsQuality: "balanced",
      },
    });
    assert.equal(valid.appearance.boardViewMode, "3d");
    assert.equal(valid.appearance.cameraPreset, "top-down");
    assert.equal(valid.appearance.graphicsQuality, "balanced");
  });
});

describe("Vocal Chess 4.0 — Lazy 3D Architecture, Assets & Single Source of Truth", () => {
  it("keeps all 7 board themes and 7 3D piece styles procedural with zero external URLs", () => {
    const texSrc = fs.readFileSync(path.join(REPO_ROOT, "src/chess3d/textures3d.ts"), "utf8");
    const matSrc = fs.readFileSync(path.join(REPO_ROOT, "src/chess3d/materials3d.ts"), "utf8");
    const geoSrc = fs.readFileSync(path.join(REPO_ROOT, "src/chess3d/pieceGeometries.ts"), "utf8");
    const boardSrc = fs.readFileSync(path.join(REPO_ROOT, "src/chess3d/ChessBoard3D.tsx"), "utf8");

    for (const theme of ["classic-green", "royal-wood", "ocean-blue", "midnight", "marble", "royal-purple", "high-contrast"]) {
      assert.match(matSrc, new RegExp(`case "${theme}":`), `Missing 3D board theme ${theme}`);
    }
    for (const style of ["classic-staunton", "minimalist", "wooden", "royal", "medieval", "modern", "accessible"]) {
      assert.match(matSrc, new RegExp(`case "${style}":`), `Missing 3D piece material ${style}`);
      assert.match(geoSrc, new RegExp(`case "${style}":`), `Missing 3D piece geometry ${style}`);
    }
    assert.doesNotMatch(texSrc + matSrc + geoSrc + boardSrc, /https?:\/\//i, "3D module must not fetch untrusted remote assets");
    assert.match(boardSrc, /frameloop="demand"/, "3D scene must use on-demand rendering");
    assert.match(boardSrc, /webglcontextlost/, "3D scene must handle WebGL context loss");
    assert.match(boardSrc, /WebGLErrorBoundary/, "3D scene must wrap Canvas in ErrorBoundary");
  });

  it("lazy-loads ChessBoard3D inside Game.tsx with 2D fallback & reduced-motion support", () => {
    const gameSrc = fs.readFileSync(path.join(REPO_ROOT, "src/Game.tsx"), "utf8");
    assert.match(gameSrc, /React\.lazy\(\(\) => import\("\.\/chess3d\/ChessBoard3D"\)\)/);
    assert.match(gameSrc, /React\.Suspense/);
    assert.match(gameSrc, /prefers-reduced-motion:\s*reduce/);
    assert.match(gameSrc, /onWebGLFallback/);
    assert.match(gameSrc, /vc-view-segmented/);
    assert.match(gameSrc, /vc-3d-quick-panel/);
    assert.match(gameSrc, /CAMERA_PRESETS/);
  });
});

