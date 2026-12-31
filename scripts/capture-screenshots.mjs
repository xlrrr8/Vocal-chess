// Captures real application screenshots from the production `vite preview` build
// into docs/screenshots/ using the already-installed Playwright Chromium binary.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const OUT_DIR = path.resolve("docs/screenshots");
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 4181;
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
    } catch {
      // Wait for server.
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not start at ${url}`);
}

async function run() {
  await waitForServer(BASE_URL);
  const browser = await chromium.launch();
  try {
    // 1. Desktop Home Page
    const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await deskCtx.newPage();
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.screenshot({ path: path.join(OUT_DIR, "home.png"), fullPage: false });

    // 2. Mode Selection (4 accessible modes)
    await page.getByRole("link", { name: /Start Playing/i }).click();
    await page.getByRole("heading", { name: /Choose your mode/i }).waitFor();
    await page.screenshot({ path: path.join(OUT_DIR, "modes.png"), fullPage: false });

    // 3. Beginner Mode + Stockfish WASM + Agent Coach
    await page.goto(`${BASE_URL}/#/game/beginner`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Play Computer/i }).click();
    await page.getByText(/Stockfish WASM/i).waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: /^e 2, White pawn/i }).click();
    await page.getByRole("button", { name: /^e 4, empty/i }).click();
    await page.locator(".moves-row .move-san").nth(1).waitFor({ state: "visible", timeout: 15000 });
    await page.waitForTimeout(600);
    await page.getByLabel(/Question for chess coach/i).fill("Explain my previous move");
    await page.locator(".coach-form button[type='submit']").click();
    await page.locator(".coach-answer").last().waitFor({ timeout: 8000 });
    await page.screenshot({ path: path.join(OUT_DIR, "beginner-game.png"), fullPage: false });
    await deskCtx.close();

    // 4. Mobile Responsive Layout (390x844)
    const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mob = await mobCtx.newPage();
    await mob.goto(`${BASE_URL}/#/game/normal`, { waitUntil: "networkidle" });
    await mob.getByRole("group", { name: /Chessboard/i }).waitFor();
    await mob.screenshot({ path: path.join(OUT_DIR, "mobile.png"), fullPage: false });
    await mobCtx.close();

    console.log("Captured screenshots:", fs.readdirSync(OUT_DIR).join(", "));
  } finally {
    await browser.close();
    server.kill("SIGTERM");
  }
}

run().catch((err) => {
  console.error("Screenshot capture failed:", err);
  server.kill("SIGTERM");
  process.exit(1);
});
