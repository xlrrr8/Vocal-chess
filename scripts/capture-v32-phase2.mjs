// Captures real Chromium screenshots of the Vocal Chess 3.2 Phase 2 Hybrid Gameplay Workspace
// (/#/game/beginner with live Stockfish eval bar & MultiPV after 1. e4 e5 2. Nf3)
// across Dark/Light, Desktop (1440x900), Laptop (1280x720), Tablet (768x1024),
// Mobile (390x844), effective 125% & 150% zoom, and Visually Impaired mode.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const OUT_DIR = path.resolve("docs/screenshots/v32-phase2");
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 4197;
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

async function playOpening(page) {
  const moves = [
    ["e 2, White pawn", "e 4, empty"],
    ["e 7, Black pawn", "e 5, empty"],
    ["g 1, White knight", "f 3, empty"],
  ];
  for (const [from, to] of moves) {
    await page.getByRole("button", { name: new RegExp(`^${from}`, "i") }).click();
    await page.getByRole("button", { name: new RegExp(`^${to}`, "i") }).click();
  }
  // Wait for real Stockfish MultiPV evaluation to settle on screen
  await page.waitForSelector(".v32-eval-line-btn", { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(600);
}

async function checkMetrics(page, label) {
  return page.evaluate((lbl) => {
    const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 4;
    const e2 = document.querySelector('button.square[aria-label^="e 2,"]') || document.querySelector("button.square");
    const sq = e2 ? e2.getBoundingClientRect() : null;
    const board = document.querySelector(".board-grid-container")?.getBoundingClientRect() || null;
    const evalText = document.querySelector(".v32-eval-readout")?.textContent?.trim() || "";
    const pvLines = Array.from(document.querySelectorAll(".v32-eval-line-btn")).map((b) => b.textContent?.trim());
    return {
      label: lbl,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      overflow,
      boardPx: board ? `${Math.round(board.width)}x${Math.round(board.height)}` : "none",
      squareDelta: sq ? Number(Math.abs(sq.width - sq.height).toFixed(2)) : -1,
      evalText,
      pvCount: pvLines.length,
    };
  }, label);
}

async function run() {
  await waitForServer(BASE_URL);
  const browser = await chromium.launch();
  const report = [];
  try {
    // 1 & 2: Desktop 1440x900 Dark & Light
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await desk.newPage();
    await page.goto(`${BASE_URL}/#/game/beginner`, { waitUntil: "networkidle" });
    await playOpening(page);
    report.push(await checkMetrics(page, "dark-1440"));
    await page.screenshot({ path: path.join(OUT_DIR, "1-dark-1440.png"), fullPage: false });

    await page.locator('.v32-icon-rail button[aria-label="Switch to light theme"]').click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    report.push(await checkMetrics(page, "light-1440"));
    await page.screenshot({ path: path.join(OUT_DIR, "2-light-1440.png"), fullPage: false });

    // Switch back to Dark for remaining captures & Accessible mode
    await page.locator('.v32-icon-rail button[aria-label="Switch to dark theme"]').click();
    await page.goto(`${BASE_URL}/#/game/visually-impaired`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    report.push(await checkMetrics(page, "visually-impaired-1440"));
    await page.screenshot({ path: path.join(OUT_DIR, "8-accessible-mode-1440.png"), fullPage: false });
    await desk.close();

    // 3: Laptop 1280x720
    const lap = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const lp = await lap.newPage();
    await lp.goto(`${BASE_URL}/#/game/beginner`, { waitUntil: "networkidle" });
    await playOpening(lp);
    report.push(await checkMetrics(lp, "laptop-1280"));
    await lp.screenshot({ path: path.join(OUT_DIR, "3-laptop-1280.png"), fullPage: false });
    await lap.close();

    // 4: Tablet 768x1024
    const tab = await browser.newContext({ viewport: { width: 768, height: 1024 } });
    const tp = await tab.newPage();
    await tp.goto(`${BASE_URL}/#/game/beginner`, { waitUntil: "networkidle" });
    await playOpening(tp);
    report.push(await checkMetrics(tp, "tablet-768"));
    await tp.screenshot({ path: path.join(OUT_DIR, "4-tablet-768.png"), fullPage: false });
    await tab.close();

    // 5: Mobile 390x844
    const mob = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mp = await mob.newPage();
    await mp.goto(`${BASE_URL}/#/game/beginner`, { waitUntil: "networkidle" });
    await playOpening(mp);
    report.push(await checkMetrics(mp, "mobile-390"));
    await mp.screenshot({ path: path.join(OUT_DIR, "5-mobile-390.png"), fullPage: false });
    await mob.close();

    // 6: Effective 125% zoom on 1440x900 (1152x720)
    const z125 = await browser.newContext({ viewport: { width: 1152, height: 720 } });
    const zp1 = await z125.newPage();
    await zp1.goto(`${BASE_URL}/#/game/beginner`, { waitUntil: "networkidle" });
    await playOpening(zp1);
    report.push(await checkMetrics(zp1, "zoom-125-1152x720"));
    await zp1.screenshot({ path: path.join(OUT_DIR, "6-zoom-125-1152x720.png"), fullPage: false });
    await z125.close();

    // 7: Effective 150% zoom on 1440x900 (960x600)
    const z150 = await browser.newContext({ viewport: { width: 960, height: 600 } });
    const zp2 = await z150.newPage();
    await zp2.goto(`${BASE_URL}/#/game/beginner`, { waitUntil: "networkidle" });
    await playOpening(zp2);
    report.push(await checkMetrics(zp2, "zoom-150-960x600"));
    await zp2.screenshot({ path: path.join(OUT_DIR, "7-zoom-150-960x600.png"), fullPage: false });
    await z150.close();

    console.log("PHASE2_METRICS=" + JSON.stringify(report, null, 2));
    console.log("Captured:", fs.readdirSync(OUT_DIR).join(", "));
  } finally {
    await browser.close();
    server.kill();
  }
}

run().catch((err) => {
  console.error("Phase 2 capture failed:", err);
  server.kill();
  process.exit(1);
});
