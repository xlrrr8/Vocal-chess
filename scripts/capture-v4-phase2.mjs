// Captures real Chromium screenshots across EVERY Vocal Chess 4.0 Phase 2 redesigned page,
// including live 3D Homepage centerpiece, WebGL-disabled 2D fallback, Visual Galleries,
// Kokoro-82M Opt-In Neural TTS card, Modes, Assistant, History, Auth, Light-theme Moves, and Mobile.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const OUT_DIR = path.resolve("docs/screenshots/v4-phase2");
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 4201;
const BASE_URL = `http://127.0.0.1:${PORT}`;

const server = spawn(
  process.execPath,
  [path.resolve("node_modules/vite/bin/vite.js"), "preview", "--port", String(PORT), "--host", "127.0.0.1", "--strictPort"],
  { stdio: "ignore" }
);

async function waitForServer(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not start at ${url}`);
}

async function run() {
  await waitForServer(BASE_URL);
  const browser = await chromium.launch({
    headless: true,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-webgl",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
    ],
  });

  const consoleErrors = [];
  const checks = [];

  try {
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await desk.newPage();
    page.on("pageerror", (e) => consoleErrors.push(e.message));

    // 1. Homepage Dark (Live 3D centerpiece)
    await page.goto(`${BASE_URL}/#/`, { waitUntil: "networkidle" });
    await page.waitForSelector(".v4-hero-stage canvas", { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(1600);
    await page.screenshot({ path: path.join(OUT_DIR, "1-home-3d-dark-1440.png"), fullPage: false });
    checks.push({ page: "home-dark", overflow: await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4) });

    // 2. Homepage Light (Marble & Gold)
    await page.getByRole("button", { name: /Light Theme/i }).click();
    await page.getByRole("button", { name: /Marble & Gold/i }).click();
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(OUT_DIR, "2-home-3d-light-1440.png"), fullPage: false });

    // 3. Light-theme Game MOVES ledger contrast verification
    await page.goto(`${BASE_URL}/#/game/beginner?view=2d`, { waitUntil: "networkidle" });
    await page.getByLabel(/Paste PGN to import/i).fill("1. e4 e5 2. Nf3 Nc6 3. Bb5");
    await page.getByRole("button", { name: /Import PGN/i }).click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT_DIR, "10-game-2d-light-fixed-1440.png"), fullPage: false });

    // Back to Dark for remaining pages
    await page.locator('.v32-icon-rail button[aria-label="Switch to dark theme"]').click();
    await page.waitForTimeout(250);

    // 4. Modes page
    await page.goto(`${BASE_URL}/#/modes`, { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT_DIR, "4-modes-dark-1440.png"), fullPage: false });
    checks.push({ page: "modes", overflow: await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4) });

    // 5. Settings — Visual Board & Piece Galleries
    await page.goto(`${BASE_URL}/#/settings`, { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT_DIR, "5-settings-galleries-1440.png"), fullPage: true });

    // 6. Settings — Voice Narration & Kokoro-82M Opt-In Card
    await page.getByRole("tab", { name: /Voice Narration/i }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT_DIR, "6-settings-voice-kokoro-1440.png"), fullPage: true });

    // 7. Assistant page
    await page.goto(`${BASE_URL}/#/assistant`, { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT_DIR, "7-assistant-dark-1440.png"), fullPage: false });

    // 8. History page
    await page.goto(`${BASE_URL}/#/history`, { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT_DIR, "8-history-dark-1440.png"), fullPage: false });

    // 9. Auth page
    await page.goto(`${BASE_URL}/#/auth`, { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT_DIR, "9-auth-dark-1440.png"), fullPage: false });
    await desk.close();

    // 3. Homepage WITHOUT WebGL (automatic 2D fallback notice check!)
    const noGlBrowser = await chromium.launch({
      headless: true,
      args: ["--disable-webgl", "--disable-webgl2", "--disable-gpu"],
    });
    const noGlCtx = await noGlBrowser.newContext({ viewport: { width: 1440, height: 900 } });
    const np = await noGlCtx.newPage();
    await np.goto(`${BASE_URL}/#/`, { waitUntil: "networkidle" });
    await np.waitForTimeout(600);
    const hasFallbackNote = await np.getByText(/2D studio preview active|WebGL unavailable/i).isVisible();
    checks.push({ page: "home-no-webgl-fallback", visible: hasFallbackNote });
    await np.screenshot({ path: path.join(OUT_DIR, "3-home-no-webgl-fallback-1440.png"), fullPage: false });
    await noGlCtx.close();
    await noGlBrowser.close();

    // 11. Mobile 390x844 Homepage
    const mob = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mp = await mob.newPage();
    await mp.goto(`${BASE_URL}/#/`, { waitUntil: "networkidle" });
    await mp.waitForTimeout(1200);
    checks.push({ page: "home-mobile-390", overflow: await mp.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4) });
    await mp.screenshot({ path: path.join(OUT_DIR, "11-home-mobile-390.png"), fullPage: false });
    await mob.close();

    console.log("V4_PHASE2_CHECKS=" + JSON.stringify(checks, null, 2));
    console.log("V4_PHASE2_ERRORS=" + JSON.stringify(consoleErrors));
    console.log("Screenshots:", fs.readdirSync(OUT_DIR).join(", "));
  } finally {
    await browser.close();
    server.kill();
  }
}

run().catch((err) => {
  console.error("V4 Phase 2 capture failed:", err);
  server.kill();
  process.exit(1);
});
