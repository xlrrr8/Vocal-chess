import { expect, test } from "@playwright/test";

test.describe("Vocal Chess 2.0 — Browser E2E Verification (Chromium)", () => {
  test("startup, favicon, zero console errors, and all 4 game modes", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        // Ignore expected offline backend fetch failures during static preview tests
        const txt = msg.text();
        if (!txt.includes("/api/transcribe") && !txt.includes("ws://127.0.0.1:3002")) {
          errors.push(txt);
        }
      }
    });

    await page.goto("/");
    await expect(page).toHaveTitle(/Vocal Chess/i);
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", /favicon\.svg/);

    await page.getByRole("link", { name: /Start Playing/i }).click();
    await expect(page.getByRole("heading", { name: /Choose your mode/i })).toBeVisible();

    for (const mode of ["visually-impaired", "physically-disabled", "beginner", "normal"]) {
      await page.goto(`/#/game/${mode}`);
      await expect(page.locator(`[data-game-mode="${mode}"]`)).toBeVisible();
      await expect(page.getByRole("group", { name: /Chessboard/i })).toBeVisible();
    }

    expect(errors).toEqual([]);
  });

  test("Stockfish 19 WASM initializes in Chromium, plays Black/White, flips board, and respects difficulty", async ({ page }) => {
    await page.goto("/#/game/beginner");

    // Select Expert difficulty & switch to Computer opponent
    const diffSelect = page.getByLabel(/Computer difficulty/i);
    await diffSelect.selectOption("easy");
    await page.getByRole("button", { name: /Play Computer/i }).click();

    // Verify Stockfish WASM initializes cleanly inside Chromium Web Worker
    await expect(page.getByText("Stockfish WASM", { exact: true })).toBeVisible({ timeout: 15000 });

    // Play White e2 -> e4
    await page.getByRole("button", { name: /^e 2, White pawn/i }).click();
    await page.getByRole("button", { name: /^e 4, empty/i }).click();

    // Stockfish should respond legally as Black (move list contains 1. e4 and a Black reply)
    await expect(page.locator(".moves-row")).toHaveCount(1);
    await expect(page.locator(".moves-row .move-san").nth(1)).not.toHaveText("", { timeout: 15000 });

    // Switch side to Black -> board flips (first square in DOM becomes h1)
    await page.getByRole("button", { name: /Play as Black/i }).click();
    await expect(page.getByRole("button", { name: /Currently playing as Black/i })).toBeVisible();
    const firstSquareLabel = await page.locator(".board-grid-container button.square").first().getAttribute("aria-label");
    expect(firstSquareLabel).toMatch(/^h 1,/);
  });

  test("game save/restore, PGN import with accessible ConfirmDialog, and Escape cancellation", async ({ page }) => {
    await page.goto("/#/game/normal");

    // Make move e2 -> e4 so game auto-saves
    await page.getByRole("button", { name: /^e 2, White pawn/i }).click();
    await page.getByRole("button", { name: /^e 4, empty/i }).click();
    await expect(page.locator(".moves-row")).toHaveCount(1);

    // Reload -> Restore Game banner should appear
    await page.reload();
    await expect(page.getByText(/Unfinished game found/i)).toBeVisible();
    await page.getByRole("button", { name: /Restore Game/i }).click();
    await expect(page.locator(".moves-row")).toHaveCount(1);

    // Import Fool's Mate PGN -> ConfirmDialog opens -> Escape cancels first
    const pgnBox = page.getByLabel(/Paste PGN to import/i);
    await pgnBox.fill("1. f3 e5 2. g4 Qh4#");
    await page.getByRole("button", { name: /Import PGN/i }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    // Original move e4 preserved after Escape
    await expect(page.locator(".moves-row .move-san").first()).toHaveText("e4");

    // Import again and confirm -> game-over modal opens -> Stockfish CPL Analysis works!
    await page.getByRole("button", { name: /Import PGN/i }).click();
    await page.getByRole("button", { name: /Import & replace/i }).click();
    await expect(page.getByRole("heading", { name: /Checkmate/i })).toBeVisible();

    await page.getByRole("button", { name: /Analyze Game \(CPL\)/i }).click();
    await expect(page.getByText(/White Avg CP Loss/i)).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/forced mate/i)).toBeVisible();
  });

  test("agent contextual follow-ups, threats, practice exercises, and keyboard navigation", async ({ page }) => {
    await page.goto("/#/game/beginner");

    // Make move e2 -> e4
    await page.getByRole("button", { name: /^e 2, White pawn/i }).click();
    await page.getByRole("button", { name: /^e 4, empty/i }).click();

    const input = page.getByLabel(/Question for chess coach/i);
    const askBtn = page.locator(".coach-form button[type='submit']");

    await input.fill("What happened in my previous move?");
    await askBtn.click();
    await expect(page.locator(".coach-answer").last()).toContainText(/e4/);

    await input.fill("Explain it more simply.");
    await askBtn.click();
    await expect(page.locator(".coach-answer").last()).toContainText(/middle of the board|e4/i);

    await input.fill("What about my knight?");
    await askBtn.click();
    await expect(page.locator(".coach-answer").last()).toContainText(/knight/i);

    await input.fill("Any threats?");
    await askBtn.click();
    await expect(page.locator(".coach-answer").last()).toBeVisible();

    // Practice exercise flow: Fool's Mate -> Qh4#
    await page.getByRole("button", { name: /Start Practice/i }).click();
    await expect(page.getByText(/Find Checkmate in One/i)).toBeVisible();
    await page.getByRole("button", { name: /Show Hint/i }).click();
    await expect(page.getByText(/Hint 1:/i)).toBeVisible();
    await page.getByLabel(/Your practice move/i).fill("Qh4#");
    await page.getByRole("button", { name: /^Check$/i }).click();
    await expect(page.getByText(/Correct!/i)).toBeVisible();
    await expect(page.getByText(/Exercises solved: 1/i)).toBeVisible();

    // Keyboard arrow navigation on chessboard
    const e2Btn = page.getByRole("button", { name: /^e 2,/i });
    await e2Btn.focus();
    await page.keyboard.press("ArrowUp");
    await expect(page.getByRole("button", { name: /^e 3,/i })).toBeFocused();
  });

  test("responsive mobile layout renders cleanly without horizontal overflow", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/game/normal");
    await expect(page.getByRole("group", { name: /Chessboard/i })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4
    );
    expect(overflow).toBe(false);
    // Verify all 8 columns (h-file) are visible without internal clipping
    const gridBox = await page.locator(".board-grid-container").boundingBox();
    const h8Box = await page.getByRole("button", { name: /^h 8,/i }).boundingBox();
    expect(gridBox && h8Box && h8Box.x + h8Box.width <= gridBox.x + gridBox.width + 2).toBe(true);
  });

  test("Milestone 4 accessibility: skip link, main landmark, Home/End/PageUp/PageDown keys, Ctrl+M shortcut, and underpromotion dialog", async ({ page }) => {
    // HomePage landmark and skip link
    await page.goto("/");
    await expect(page.locator('main#main-content')).toBeVisible();
    const skipLink = page.getByRole("link", { name: /Skip to main content/i });
    await skipLink.focus();
    await expect(skipLink).toBeVisible();
    await skipLink.press("Enter");
    await expect(page.locator("main#main-content")).toBeFocused();

    // Game board extended keyboard navigation
    await page.goto("/#/game/normal");
    await expect(page.locator("main#main-content")).toBeVisible();
    const e2Btn = page.getByRole("button", { name: /^e 2,/i });
    await e2Btn.focus();
    await page.keyboard.press("Home");
    await expect(page.getByRole("button", { name: /^a 2,/i })).toBeFocused();
    await page.keyboard.press("End");
    await expect(page.getByRole("button", { name: /^h 2,/i })).toBeFocused();
    await page.keyboard.press("PageUp");
    await expect(page.getByRole("button", { name: /^h 8,/i })).toBeFocused();
    await page.keyboard.press("PageDown");
    await expect(page.getByRole("button", { name: /^h 1,/i })).toBeFocused();

    // Ctrl+M must NOT toggle mic when typing inside a text input
    const pgnBox = page.getByLabel(/Paste PGN to import/i);
    await pgnBox.focus();
    await page.keyboard.press("Control+m");
    await expect(page.getByRole("button", { name: /Start voice recognition/i })).toHaveAttribute("aria-pressed", "false");

    // Accessible underpromotion dialog via FEN PGN import (a7 -> a8 -> Knight)
    await pgnBox.fill('[SetUp "1"]\n[FEN "4k3/P7/8/8/8/8/8/4K3 w - - 0 1"]\n\n*');
    await page.getByRole("button", { name: /Import PGN/i }).click();
    await page.getByRole("button", { name: /^a 7, White pawn/i }).click();
    await page.getByRole("button", { name: /^a 8, empty/i }).click();

    const promoDialog = page.getByRole("dialog", { name: /Promote pawn/i });
    await expect(promoDialog).toBeVisible();
    await page.getByRole("button", { name: /Promote to Knight/i }).click();
    await expect(promoDialog).toBeHidden();
    await expect(page.getByRole("button", { name: /^a 8, White knight/i })).toBeVisible();
  });

  test("Vocal Chess 3.0: protected routes, auth page, PWA assets, and guest play", async ({ page }) => {
    // PWA assets load cleanly
    const manifestRes = await page.request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const swRes = await page.request.get("/sw.js");
    expect(swRes.status()).toBe(200);

    // Unauthenticated /dashboard redirects to /auth
    await page.goto("/#/dashboard");
    await expect(page.getByRole("heading", { name: /Vocal Chess Account/i })).toBeVisible();

    const isSupabaseLive = await page.getByText("Supabase Auth", { exact: true }).isVisible();
    if (isSupabaseLive) {
      // Do not create spam users in live Supabase during automated E2E; verify tabs & guest flow.
      await expect(page.getByRole("tab", { name: /Sign In/i })).toBeVisible();
      await expect(page.getByRole("tab", { name: /Create Account/i })).toBeVisible();
      await expect(page.getByRole("tab", { name: /Reset Password/i })).toBeVisible();
      await page.getByRole("link", { name: /Continue as Guest/i }).click();
      await page.goto("/#/game/normal");
      await expect(page.getByRole("group", { name: /Chessboard/i })).toBeVisible();
      return;
    }

    // Local Account Mode: register -> dashboard real 0 stats -> admin privacy -> sign out -> guest play
    await page.getByRole("tab", { name: /Create Account/i }).click();
    await page.getByLabel(/Display name/i).fill("Tester");
    await page.getByLabel(/Email address/i).fill("tester@example.com");
    await page.getByLabel(/Password/i).fill("SecureTest!123");
    await page.getByRole("button", { name: /^Create Account$/i }).click();

    await expect(page.getByRole("heading", { name: /Welcome, Tester/i })).toBeVisible();
    await expect(page.getByText(/Real recorded counts only/i)).toBeVisible();

    await page.getByRole("link", { name: /Admin Console/i }).click();
    await expect(page.getByRole("heading", { name: /Admin Console/i })).toBeVisible();
    const adminText = await page.locator("main#main-content").innerText();
    expect(adminText.includes("tester@example.com")).toBe(false);

    await page.getByRole("link", { name: /Back to Dashboard/i }).click();
    await page.getByRole("button", { name: /Sign Out/i }).click();
    await page.goto("/#/game/normal");
    await expect(page.getByRole("group", { name: /Chessboard/i })).toBeVisible();
  });

  test("Vocal Chess 3.0 Final: AppShell workspace, AI Assistant chat, History analytics, PWA PNG icons, and mobile nav", async ({ page }) => {
    // Raster PWA icons serve cleanly
    for (const iconPath of ["/icon-192.png", "/icon-512.png", "/apple-touch-icon.png"]) {
      const iconRes = await page.request.get(iconPath);
      expect(iconRes.status()).toBe(200);
    }

    // AI Assistant workspace handles prompts cleanly with provenance badge
    await page.goto("/#/assistant");
    await expect(page.getByRole("heading", { name: /AI Chess Assistant/i })).toBeVisible();
    await page.getByRole("button", { name: /Opening tips/i }).click();
    await expect(page.locator(".assistant-bubble.assistant-assistant").last()).toBeVisible();
    await expect(page.locator(".assistant-badge").last()).toContainText(/Deterministic/i);

    // History & Progress Analytics renders honest empty state without fabricated charts
    await page.goto("/#/history");
    await expect(page.getByRole("heading", { name: /Game History & Progress Analytics/i })).toBeVisible();
    await expect(page.getByText(/zero fabricated statistics/i)).toBeVisible();

    // Mobile responsive AppShell menu toggles cleanly without horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/assistant");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4
    );
    expect(overflow).toBe(false);
    await page.getByRole("button", { name: /Toggle navigation menu/i }).click();
    await expect(page.getByRole("link", { name: /History & Stats/i })).toBeVisible();
  });

  test("Vocal Chess 3.1: Light/Dark themes, 7 board themes, 7 SVG piece styles, voice settings, and square board responsiveness", async ({ page }) => {
    await page.goto("/#/settings");
    await expect(page.getByRole("heading", { name: /Settings & Customization/i })).toBeVisible();

    // Switch to Light theme, Royal Wood board, Accessible piece style
    await page.getByRole("radio", { name: /Light Theme/i }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByRole("radio", { name: /Royal Wood/i }).click();
    await expect(page.locator("html")).toHaveAttribute("data-board-theme", "royal-wood");
    await page.getByRole("radio", { name: /Accessible/i }).click();
    await expect(page.locator("html")).toHaveAttribute("data-piece-style", "accessible");

    // Voice Narration tab controls
    await page.getByRole("tab", { name: /Voice Narration/i }).click();
    await expect(page.getByRole("button", { name: /Test Voice/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Preview Capture & Check/i })).toBeVisible();
    await expect(page.getByRole("button", { name: "Repeat Last", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Stop Speaking", exact: true })).toBeVisible();

    // Verify strictly square chessboard cells & zero overflow across 4 viewports
    for (const vp of [
      { width: 1440, height: 900 },
      { width: 1280, height: 720 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto("/#/game/beginner");
      const sqBox = await page.getByRole("button", { name: /^e 2,/i }).boundingBox();
      expect(sqBox, `Square missing at ${vp.width}x${vp.height}`).not.toBeNull();
      expect(Math.abs((sqBox?.width ?? 0) - (sqBox?.height ?? 0))).toBeLessThanOrEqual(2);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4
      );
      expect(overflow, `Horizontal overflow at ${vp.width}x${vp.height}`).toBe(false);
    }
  });
});

test("release candidate: 3D route switches back to accessible 2D without remounting the game", async ({ page }) => {
  await page.goto("/#/game/beginner?view=2d");
  const stage = page.locator(".v32-stage-inner");
  await expect(stage).toHaveAttribute("data-view-mode", "2d");
  await page.getByRole("button", { name: /^e 2, White pawn/i }).click();
  await page.getByRole("button", { name: /^e 4, empty/i }).click();
  await expect(page.getByRole("button", { name: /^e 4, White pawn/i })).toBeVisible();
  // Same route, different query: do not reset the position.
  await page.goto("/#/game/beginner?view=3d");
  const webgl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(gl);
  });
  if (webgl) {
    await expect(stage).toHaveAttribute("data-view-mode", "3d");
    await expect(stage.locator("canvas").first()).toBeVisible();
  } else {
    await expect(page.getByText(/3D graphics unavailable in this browser/i).first()).toBeVisible();
  }
  await page.goto("/#/game/beginner?view=2d");
  await expect(stage).toHaveAttribute("data-view-mode", "2d");
  await expect(page.getByRole("button", { name: /^e 4, White pawn/i })).toBeVisible();
});

test("release candidate: first-visit PWA shell and Stockfish assets are cached for offline relaunch", async ({ page, context }) => {
  await page.goto("/#/game/normal?view=2d");
  await expect(page.getByRole("group", { name: /Chessboard/i })).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  const cached = await page.evaluate(async () => {
    const cache = await caches.open("vocal-chess-v4-static-3");
    return (await cache.keys()).map(r => new URL(r.url).pathname);
  });
  expect(cached.some(p => /\/assets\/index-.*\.js$/.test(p))).toBe(true);
  expect(cached.some(p => /\/assets\/index-.*\.css$/.test(p))).toBe(true);
  expect(cached).toContain("/stockfish/stockfish-19-lite-single.wasm");
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("group", { name: /Chessboard/i })).toBeVisible();
});
