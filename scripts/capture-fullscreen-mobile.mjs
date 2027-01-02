// Captures real Chromium screenshots of the redesigned Distraction-Free Fullscreen mode,
// Mobile Landscape (740x360), Compact Android Portrait (360x740), Normal Mode, and Voice Personalities.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const OUT_DIR = path.resolve("docs/screenshots/v4-nlu-fs");
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 4205;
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

  const checks = [];
  const errors = [];

  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));

    // 1. Normal mode clean distraction-free view
    await page.goto(`${BASE_URL}/#/game/normal?view=2d`, { waitUntil: "networkidle" });
    await page.getByLabel(/Paste PGN to import/i).fill("1. e4 e5 2. Nf3 Nc6");
    await page.getByRole("button", { name: /Import PGN/i }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT_DIR, "5-normal-mode-clean-1440.png"), fullPage: false });
    checks.push({ view: "normal-1440", overflow: await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4) });

    // 2. Desktop Distraction-Free Fullscreen (2D)
    await page.getByRole("button", { name: /^Fullscreen$/i }).click();
    await page.waitForTimeout(400);
    const fsActive = await page.locator('.app-root[data-fullscreen-mode="true"]').isVisible();
    checks.push({ view: "fullscreen-2d-1440", active: fsActive, overflow: await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4) });
    await page.screenshot({ path: path.join(OUT_DIR, "1-fullscreen-desktop-2d-1440.png"), fullPage: false });

    // 3. Desktop Distraction-Free Fullscreen (3D!)
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await page.waitForTimeout(1600);
    checks.push({ view: "fullscreen-3d-1440", overflow: await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4) });
    await page.screenshot({ path: path.join(OUT_DIR, "2-fullscreen-desktop-3d-1440.png"), fullPage: false });

    // Exit fullscreen back to normal
    await page.getByRole("button", { name: /Exit Fullscreen/i }).click();
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await page.waitForTimeout(250);

    // 4. Settings -> Voice Personalities
    await page.goto(`${BASE_URL}/#/settings`, { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: /Voice Narration/i }).click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(OUT_DIR, "6-voice-personalities-1440.png"), fullPage: false });

    // 5. Mobile Landscape (Android phone rotated: 740x360)
    await page.setViewportSize({ width: 740, height: 360 });
    await page.goto(`${BASE_URL}/#/game/normal?view=2d`, { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    checks.push({ view: "mobile-landscape-740x360", overflow: await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4) });
    await page.screenshot({ path: path.join(OUT_DIR, "3-mobile-landscape-740x360.png"), fullPage: false });

    // 6. Compact Android Portrait (360x740)
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(`${BASE_URL}/#/game/normal?view=2d`, { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    checks.push({ view: "mobile-portrait-360x740", overflow: await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4) });
    await page.screenshot({ path: path.join(OUT_DIR, "4-mobile-portrait-360x740.png"), fullPage: false });

    await ctx.close();
    console.log("NLU_FS_CHECKS=" + JSON.stringify(checks, null, 2));
    console.log("NLU_FS_ERRORS=" + JSON.stringify(errors));
  } finally {
    await browser.close();
    server.kill();
  }
}

run().catch((err) => {
  console.error("Fullscreen/mobile capture failed:", err);
  server.kill();
  process.exit(1);
});
