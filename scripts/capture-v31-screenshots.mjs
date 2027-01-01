// Captures real Vocal Chess 3.1 screenshots across desktop, laptop, tablet, mobile,
// Light theme, Royal Wood board, Accessible pieces, and Voice Narration settings.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const OUT_DIR = path.resolve("docs/screenshots/v31");
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 4191;
const BASE_URL = `http://127.0.0.1:${PORT}`;

const server = spawn(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["vite", "preview", "--port", String(PORT), "--host", "127.0.0.1", "--strictPort"],
  { stdio: "ignore", shell: process.platform === "win32" }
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
  const browser = await chromium.launch();
  try {
    // 1. Desktop 1440x900 — Dark Theme Home + Beginner Game + Settings (Appearance + Voice)
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await desk.newPage();

    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.screenshot({ path: path.join(OUT_DIR, "home-dark-1440.png"), fullPage: false });

    await page.goto(`${BASE_URL}/#/game/beginner`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /^e 2, White pawn/i }).click();
    await page.getByRole("button", { name: /^e 4, empty/i }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT_DIR, "game-dark-1440.png"), fullPage: false });

    await page.goto(`${BASE_URL}/#/settings`, { waitUntil: "networkidle" });
    await page.screenshot({ path: path.join(OUT_DIR, "settings-board-dark.png"), fullPage: false });

    // Switch to Voice Narration tab
    await page.getByRole("tab", { name: /Voice Narration/i }).click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT_DIR, "settings-voice-dark.png"), fullPage: false });

    // Switch to Light Theme + Royal Wood board + Royal pieces
    await page.getByRole("tab", { name: /Appearance & Board/i }).click();
    await page.getByRole("radio", { name: /Light Theme/i }).click();
    await page.getByRole("radio", { name: /Royal Wood/i }).click();
    await page.getByRole("radio", { name: /^Royal$/i }).click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT_DIR, "settings-light-royal.png"), fullPage: false });

    await page.goto(`${BASE_URL}/#/game/beginner`, { waitUntil: "networkidle" });
    await page.screenshot({ path: path.join(OUT_DIR, "game-light-wood-1440.png"), fullPage: false });
    await desk.close();

    // 2. Laptop 1280x720
    const lap = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const lPage = await lap.newPage();
    await lPage.goto(`${BASE_URL}/#/game/beginner`, { waitUntil: "networkidle" });
    await lPage.screenshot({ path: path.join(OUT_DIR, "game-laptop-1280.png"), fullPage: false });
    await lap.close();

    // 3. Tablet 768x1024
    const tab = await browser.newContext({ viewport: { width: 768, height: 1024 } });
    const tPage = await tab.newPage();
    await tPage.goto(`${BASE_URL}/#/game/beginner`, { waitUntil: "networkidle" });
    await tPage.screenshot({ path: path.join(OUT_DIR, "game-tablet-768.png"), fullPage: false });
    await tab.close();

    // 4. Mobile 390x844
    const mob = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mPage = await mob.newPage();
    await mPage.goto(`${BASE_URL}/#/game/beginner`, { waitUntil: "networkidle" });
    await mPage.screenshot({ path: path.join(OUT_DIR, "game-mobile-390.png"), fullPage: false });
    await mob.close();

    console.log("Captured V3.1 screenshots:", fs.readdirSync(OUT_DIR).join(", "));
  } finally {
    await browser.close();
    server.kill("SIGTERM");
  }
}

run().catch((err) => {
  console.error("V3.1 screenshot capture failed:", err);
  server.kill("SIGTERM");
  process.exit(1);
});
