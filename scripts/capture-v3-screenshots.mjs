// Captures real Vocal Chess 3.0 screenshots from `vite preview` into docs/screenshots/.
// Never fabricates user statistics or fakes authenticated state.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const OUT_DIR = path.resolve("docs/screenshots");
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 4185;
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
    const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await deskCtx.newPage();

    // 1. V3 Auth Page
    await page.goto(`${BASE_URL}/#/auth`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: /Vocal Chess Account/i }).waitFor();
    await page.screenshot({ path: path.join(OUT_DIR, "v3-auth.png"), fullPage: false });

    // 2. V3 AI Chess Assistant Workspace (with real deterministic prompt response)
    await page.goto(`${BASE_URL}/#/assistant`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: /AI Chess Assistant/i }).waitFor();
    await page.getByRole("button", { name: /Opening tips/i }).click();
    await page.waitForTimeout(350);
    await page.getByRole("button", { name: /What is a fork\?/i }).click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(OUT_DIR, "v3-assistant.png"), fullPage: false });

    // 3. V3 Game History & Analytics (honest empty state, zero fabricated stats)
    await page.goto(`${BASE_URL}/#/history`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: /Game History & Progress Analytics/i }).waitFor();
    await page.screenshot({ path: path.join(OUT_DIR, "v3-history.png"), fullPage: false });
    await deskCtx.close();

    // 4. V3 Mobile AppShell (390x844)
    const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mob = await mobCtx.newPage();
    await mob.goto(`${BASE_URL}/#/assistant`, { waitUntil: "networkidle" });
    await mob.getByRole("heading", { name: /AI Chess Assistant/i }).waitFor();
    await mob.screenshot({ path: path.join(OUT_DIR, "v3-mobile-assistant.png"), fullPage: false });
    await mobCtx.close();

    console.log("Captured V3 screenshots:", fs.readdirSync(OUT_DIR).filter((f) => f.startsWith("v3-")).join(", "));
  } finally {
    await browser.close();
    server.kill("SIGTERM");
  }
}

run().catch((err) => {
  console.error("V3 screenshot capture failed:", err);
  server.kill("SIGTERM");
  process.exit(1);
});
