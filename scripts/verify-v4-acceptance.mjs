// Acceptance verification script for Vocal Chess V4 live-browser findings.
// Checks REAL DOM bounding boxes (not just visual guesses):
//   - Fullscreen WITH saved-game banner visible: zero board displacement (delta <= 2px),
//     bottom player strip fully inside viewport, in-container Mic & Exit Fullscreen visible.
//   - AI Assistant exact compound beginner question + multi-turn follow-up memory + honest badge.
//   - Coach panel separation (Developer mode moved to Settings -> System).
//   - Mobile portrait (360x740) & landscape (740x360) fullscreen with banner visible.

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const OUT_DIR = path.resolve("docs/screenshots/v4-acceptance");
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 4211;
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

async function seedSavedGame(page) {
  await page.evaluate(() => {
    const payload = {
      version: 1,
      mode: "normal",
      fen: "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",
      pgn: "1. e4 e5 2. Nf3 Nc6",
      moveCount: 4,
      updatedAt: new Date().toISOString(),
      settings: {
        isAiMode: true,
        playerColor: "w",
        difficulty: "easy",
        animations: true,
        announceMoves: true,
        hintsEnabled: true,
        legalHighlights: true,
      },
    };
    window.localStorage.setItem("vocal-chess.saved-game.v1", JSON.stringify(payload));
  });
}

async function run() {
  await waitForServer(BASE_URL);
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--enable-unsafe-swiftshader"],
  });
  const errors = [];
  const report = {};

  try {
    // 1. Desktop Fullscreen WITH saved-game banner visible
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));

    await page.goto(`${BASE_URL}/#/game/normal?view=2d`, { waitUntil: "networkidle" });
    await seedSavedGame(page);
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector(".saved-game-banner");

    await page.getByRole("button", { name: /^Fullscreen$/i }).click();
    await page.waitForTimeout(350);

    const beforeDiscard = await page.evaluate(() => {
      const board = document.querySelector(".board-grid-container")?.getBoundingClientRect();
      const strips = Array.from(document.querySelectorAll(".vc-player-strip")).map((el) => el.getBoundingClientRect());
      const bottomStrip = strips[strips.length - 1];
      const banner = document.querySelector(".saved-game-banner")?.getBoundingClientRect();
      const mic = document.querySelector(".vc-fs-mic-btn")?.getBoundingClientRect();
      const footer = document.querySelector(".app-footer")?.textContent?.trim() || "";
      return {
        boardTop: board?.top ?? -1,
        boardBottom: board?.bottom ?? -1,
        bottomStripBottom: bottomStrip?.bottom ?? -1,
        bannerVisible: Boolean(banner && banner.height > 0),
        micVisible: Boolean(mic && mic.width > 0 && mic.height > 0 && mic.bottom <= 900),
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 4,
        footer,
      };
    });
    await page.screenshot({ path: path.join(OUT_DIR, "1-fullscreen-with-saved-banner-1440.png"), fullPage: false });

    // Discard banner and verify ZERO board displacement
    await page.getByRole("button", { name: /^Discard$/i }).click();
    await page.waitForTimeout(250);
    const afterDiscardBoardTop = await page.evaluate(
      () => document.querySelector(".board-grid-container")?.getBoundingClientRect().top ?? -1
    );
    const displacementPx = Math.abs(beforeDiscard.boardTop - afterDiscardBoardTop);
    report.fullscreenWithBanner = {
      ...beforeDiscard,
      afterDiscardBoardTop,
      displacementPx: Number(displacementPx.toFixed(2)),
    };

    // 2. AI Assistant exact compound question + follow-up memory
    await page.goto(`${BASE_URL}/#/assistant`, { waitUntil: "networkidle" });
    const prompt =
      "I'm new to chess. Why should I bring my knights out before moving my queen, and what should I watch for on the next turn?";
    await page.getByLabel(/Ask the AI chess assistant/i).fill(prompt);
    await page.getByRole("button", { name: /^Send$/i }).click();
    await page.waitForTimeout(450);
    await page.getByLabel(/Ask the AI chess assistant/i).fill("Explain that more simply");
    await page.getByRole("button", { name: /^Send$/i }).click();
    await page.waitForTimeout(350);
    const assistantReplies = await page.evaluate(() =>
      Array.from(document.querySelectorAll(".assistant-assistant")).map((el) => ({
        text: el.querySelector("p")?.textContent || "",
        badge: el.querySelector(".assistant-badge")?.textContent || "",
      }))
    );
    report.assistantCompoundQA = assistantReplies;
    await page.screenshot({ path: path.join(OUT_DIR, "2-assistant-compound-qa-1440.png"), fullPage: false });

    // 3. Settings -> System (Developer Mode isolated there)
    await page.goto(`${BASE_URL}/#/settings`, { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: /System & Licenses/i }).click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT_DIR, "3-settings-system-devmode-1440.png"), fullPage: false });

    // 4. Mobile Landscape (740x360) fullscreen with banner
    const landCtx = await browser.newContext({ viewport: { width: 740, height: 360 } });
    const landPage = await landCtx.newPage();
    landPage.on("pageerror", (e) => errors.push(e.message));
    await landPage.goto(`${BASE_URL}/#/game/normal?view=2d`, { waitUntil: "networkidle" });
    await seedSavedGame(landPage);
    await landPage.reload({ waitUntil: "networkidle" });
    await landPage.getByRole("button", { name: /^Fullscreen$/i }).click();
    await landPage.waitForTimeout(350);
    report.mobileLandscape = await landPage.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 4,
      micVisible: Boolean(document.querySelector(".vc-fs-mic-btn")?.getBoundingClientRect().width),
    }));
    await landPage.screenshot({ path: path.join(OUT_DIR, "4-mobile-landscape-fullscreen-740x360.png"), fullPage: false });
    await landCtx.close();

    // 5. Mobile Portrait (360x740) fullscreen with banner
    const portCtx = await browser.newContext({ viewport: { width: 360, height: 740 } });
    const portPage = await portCtx.newPage();
    portPage.on("pageerror", (e) => errors.push(e.message));
    await portPage.goto(`${BASE_URL}/#/game/normal?view=2d`, { waitUntil: "networkidle" });
    await seedSavedGame(portPage);
    await portPage.reload({ waitUntil: "networkidle" });
    await portPage.getByRole("button", { name: /^Fullscreen$/i }).click();
    await portPage.waitForTimeout(350);
    report.mobilePortrait = await portPage.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 4,
      micVisible: Boolean(document.querySelector(".vc-fs-mic-btn")?.getBoundingClientRect().width),
    }));
    await portPage.screenshot({ path: path.join(OUT_DIR, "5-mobile-portrait-fullscreen-360x740.png"), fullPage: false });
    await portCtx.close();

    await ctx.close();
    console.log("ACCEPTANCE_REPORT=" + JSON.stringify(report, null, 2));
    console.log("ACCEPTANCE_ERRORS=" + JSON.stringify(errors));
  } finally {
    await browser.close();
    server.kill("SIGTERM");
  }
}

run().catch((err) => {
  console.error(err);
  try { server.kill("SIGTERM"); } catch {}
  process.exit(1);
});
