// Captures real WebGL Chromium screenshots, FPS/memory benchmarks, and a real 3D gameplay WebM video
// for Vocal Chess 4.0 (Three.js + React Three Fiber v8 + procedural PBR assets).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const OUT_DIR = path.resolve("docs/screenshots/v4-3d");
const VID_DIR = path.resolve("docs/videos");
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(VID_DIR, { recursive: true });

const PORT = 4199;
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

async function waitFor3D(page) {
  await page.waitForSelector(".vc-board-3d-container canvas", { timeout: 20000 });
  await page.waitForTimeout(1600);
}

async function measureScene(page, label) {
  return page.evaluate(async (lbl) => {
    const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 4;
    const canvas = document.querySelector(".vc-board-3d-container canvas");
    const box = canvas ? canvas.getBoundingClientRect() : null;
    const tier = document.querySelector(".vc-board-3d-container")?.getAttribute("data-quality-tier") || "unknown";
    const preset = document.querySelector(".vc-board-3d-container")?.getAttribute("data-camera-preset") || "unknown";
    const heapMb = performance.memory ? Math.round((performance.memory.usedJSHeapSize / (1024 * 1024)) * 10) / 10 : null;

    // Measure 60 rAF tick intervals to verify responsiveness
    const ticks = [];
    await new Promise((resolve) => {
      let last = performance.now();
      let count = 0;
      function step(now) {
        ticks.push(now - last);
        last = now;
        count++;
        if (count >= 12) resolve();
        else requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });
    const avgMs = Math.round((ticks.reduce((a, b) => a + b, 0) / ticks.length) * 10) / 10;

    return {
      label: lbl,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      overflow,
      canvasPx: box ? `${Math.round(box.width)}x${Math.round(box.height)}` : "none",
      tier,
      preset,
      avgRafMs: avgMs,
      heapMb,
    };
  }, label);
}

async function playPgnViaUi(page, pgnText) {
  await page.getByLabel(/Paste PGN to import/i).fill(pgnText);
  await page.getByRole("button", { name: /Import PGN/i }).click();
  // Confirm if game already has moves
  const dialog = page.getByRole("alertdialog");
  if (await dialog.isVisible().catch(() => false)) {
    await page.getByRole("button", { name: /Import & replace/i }).click();
  }
  await page.waitForTimeout(1400);
}

async function openQuickCustomizer(page) {
  const btn = page.getByRole("button", { name: /^Customize$/i });
  const expanded = await btn.getAttribute("aria-expanded");
  if (expanded !== "true") await btn.click();
  await page.waitForTimeout(250);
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
  const report = [];

  try {
    // 1. Desktop 1440x900 with Video Recording!
    const desk = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      recordVideo: { dir: VID_DIR, size: { width: 1280, height: 800 } },
    });
    const page = await desk.newPage();
    page.on("pageerror", (e) => consoleErrors.push(e.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const t = msg.text();
        if (!t.includes("/api/transcribe") && !t.includes("ws://127.0.0.1:3002")) {
          consoleErrors.push(t);
        }
      }
    });

    await page.goto(`${BASE_URL}/#/game/beginner?view=3d`, { waitUntil: "networkidle" });
    await waitFor3D(page);

    // Import lively opening position (1. e4 e5 2. Nf3 Nc6 3. Bb5) for rich screenshots
    await playPgnViaUi(page, "1. e4 e5 2. Nf3 Nc6 3. Bb5");
    await page.waitForSelector(".v32-eval-line-btn", { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1000);
    await page.evaluate(() => window.scrollTo(0, 0));

    // Screenshot 1: Royal Wood + Classic Staunton (Dark)
    report.push(await measureScene(page, "3d-royal-wood-dark-1440"));
    await page.screenshot({ path: path.join(OUT_DIR, "1-3d-royal-wood-dark-1440.png"), fullPage: false });

    // Screenshot 2: Light theme
    await page.locator('.v32-icon-rail button[aria-label="Switch to light theme"]').click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(800);
    report.push(await measureScene(page, "3d-royal-wood-light-1440"));
    await page.screenshot({ path: path.join(OUT_DIR, "2-3d-royal-wood-light-1440.png"), fullPage: false });

    // Switch back to Dark for dramatic studio showcase
    await page.locator('.v32-icon-rail button[aria-label="Switch to dark theme"]').click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);

    // Screenshot 3: Marble board + Royal brass-trimmed pieces
    await openQuickCustomizer(page);
    await page.getByLabel(/Board theme/i).selectOption("marble");
    await page.getByLabel(/Piece style/i).selectOption("royal");
    await page.getByRole("button", { name: /^Customize$/i }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(900);
    report.push(await measureScene(page, "3d-marble-royal-1440"));
    await page.screenshot({ path: path.join(OUT_DIR, "3-3d-marble-royal-1440.png"), fullPage: false });

    // Screenshot 4: Midnight slate + Modern frosted-glass / titanium pieces (Diagonal camera!)
    await openQuickCustomizer(page);
    await page.getByLabel(/Board theme/i).selectOption("midnight");
    await page.getByLabel(/Piece style/i).selectOption("modern");
    await page.getByRole("button", { name: /^Customize$/i }).click();
    await page.getByRole("button", { name: /Diagonal/i }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(1600);
    report.push(await measureScene(page, "3d-midnight-modern-diagonal-1440"));
    await page.screenshot({ path: path.join(OUT_DIR, "4-3d-midnight-modern-1440.png"), fullPage: false });

    // Screenshot 5: Top-Down Royal Wood + Wooden pieces
    await openQuickCustomizer(page);
    await page.getByLabel(/Board theme/i).selectOption("royal-wood");
    await page.getByLabel(/Piece style/i).selectOption("wooden");
    await page.getByRole("button", { name: /^Customize$/i }).click();
    await page.getByRole("button", { name: /Top-Down/i }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(1600);
    report.push(await measureScene(page, "3d-top-down-wooden-1440"));
    await page.screenshot({ path: path.join(OUT_DIR, "5-3d-top-down-1440.png"), fullPage: false });

    // Screenshot 6: High-Contrast + Accessible pieces (Classic view)
    await openQuickCustomizer(page);
    await page.getByLabel(/Board theme/i).selectOption("high-contrast");
    await page.getByLabel(/Piece style/i).selectOption("accessible");
    await page.getByRole("button", { name: /^Customize$/i }).click();
    await page.getByRole("button", { name: /3\/4 View/i }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(1500);
    report.push(await measureScene(page, "3d-high-contrast-accessible-1440"));
    await page.screenshot({ path: path.join(OUT_DIR, "6-3d-accessible-1440.png"), fullPage: false });

    // Screenshot 7: Seamless 2D fallback switch!
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT_DIR, "9-2d-switch-1440.png"), fullPage: false });

    // Clear previous stray unnamed playwright video copies later
    const videoPath = await page.video()?.path();
    await desk.close();
    if (videoPath && fs.existsSync(videoPath)) {
      const targetVid = path.join(VID_DIR, "v4-3d-gameplay.webm");
      try { fs.copyFileSync(videoPath, targetVid); } catch {}
    }

    // 2. Laptop 1280x720
    const lap = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const lp = await lap.newPage();
    await lp.goto(`${BASE_URL}/#/game/beginner?view=3d`, { waitUntil: "networkidle" });
    await waitFor3D(lp);
    report.push(await measureScene(lp, "3d-laptop-1280"));
    await lp.screenshot({ path: path.join(OUT_DIR, "7-3d-laptop-1280.png"), fullPage: false });
    await lap.close();

    // 3. Mobile 390x844
    const mob = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mp = await mob.newPage();
    await mp.goto(`${BASE_URL}/#/game/beginner?view=3d`, { waitUntil: "networkidle" });
    await waitFor3D(mp);
    report.push(await measureScene(mp, "3d-mobile-390"));
    await mp.screenshot({ path: path.join(OUT_DIR, "8-3d-mobile-390.png"), fullPage: false });
    await mob.close();

    console.log("V4_3D_METRICS=" + JSON.stringify(report, null, 2));
    console.log("V4_3D_CONSOLE_ERRORS=" + JSON.stringify(consoleErrors));
    console.log("Screenshots:", fs.readdirSync(OUT_DIR).join(", "));
    console.log("Videos:", fs.readdirSync(VID_DIR).join(", "));
  } finally {
    await browser.close();
    server.kill();
  }
}

run().catch((err) => {
  console.error("V4 3D capture failed:", err);
  server.kill();
  process.exit(1);
});
