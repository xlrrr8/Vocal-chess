// Captures real Chromium screenshots of all 3 Vocal Chess 3.2 Phase 1 prototypes
// across Dark/Light themes, Desktop (1440x900), Laptop (1280x720), Tablet (768x1024), Mobile (390x844).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const OUT_DIR = path.resolve("docs/screenshots/v32-prototypes");
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 4196;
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
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await desk.newPage();

    // Gallery comparison
    await page.goto(`${BASE_URL}/#/prototypes`, { waitUntil: "networkidle" });
    await page.screenshot({ path: path.join(OUT_DIR, "0-gallery-1440.png"), fullPage: false });

    // Capture Dark + Light for all 3 directions
    for (const v of ["atelier", "instrument", "sanctuary"]) {
      await page.goto(`${BASE_URL}/#/prototypes/${v}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(OUT_DIR, `${v}-dark-1440.png`), fullPage: false });

      await page.getByRole("button", { name: /Preview Light/i }).click();
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(OUT_DIR, `${v}-light-1440.png`), fullPage: false });
      await page.getByRole("button", { name: /Preview Dark/i }).click();
    }
    await desk.close();

    // Laptop 1280x720 (Atelier)
    const lap = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const lp = await lap.newPage();
    await lp.goto(`${BASE_URL}/#/prototypes/atelier`, { waitUntil: "networkidle" });
    await lp.screenshot({ path: path.join(OUT_DIR, "atelier-laptop-1280.png"), fullPage: false });
    await lap.close();

    // Tablet 768x1024 (Instrument)
    const tab = await browser.newContext({ viewport: { width: 768, height: 1024 } });
    const tp = await tab.newPage();
    await tp.goto(`${BASE_URL}/#/prototypes/instrument`, { waitUntil: "networkidle" });
    await tp.screenshot({ path: path.join(OUT_DIR, "instrument-tablet-768.png"), fullPage: false });
    await tab.close();

    // Mobile 390x844 (Sanctuary)
    const mob = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mp = await mob.newPage();
    await mp.goto(`${BASE_URL}/#/prototypes/sanctuary`, { waitUntil: "networkidle" });
    await mp.screenshot({ path: path.join(OUT_DIR, "sanctuary-mobile-390.png"), fullPage: false });
    await mob.close();

    console.log("Captured V3.2 prototypes:", fs.readdirSync(OUT_DIR).join(", "));
  } finally {
    await browser.close();
    server.kill("SIGTERM");
  }
}

run().catch((err) => {
  console.error("Prototype capture failed:", err);
  server.kill("SIGTERM");
  process.exit(1);
});
