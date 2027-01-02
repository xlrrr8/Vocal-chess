import { expect, test, type Page } from "@playwright/test";

async function assertBoardFits(page: Page, selector: string, square: boolean) {
  await expect(page.locator(selector)).toBeVisible();
  await expect.poll(async () => page.evaluate(({ selector, square }) => {
    const root = document.querySelector(".app-root")!;
    const row = document.querySelector(".v32-board-with-eval")!;
    const board = document.querySelector(selector)!;
    const b = board.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    const fit = root.getBoundingClientRect();
    const strips = [...document.querySelectorAll(".vc-player-strip")].map(el => el.getBoundingClientRect());
    const gauge = document.querySelector(".v32-eval-col")!;
    const used = getComputedStyle(gauge).display === "none" ? 0 : gauge.getBoundingClientRect().width + 12;
    const target = Math.min(r.height, r.width - used);
    return b.width > 80 && b.height > 80 &&
      b.left >= r.left - 2 && b.right <= r.right + 2 && b.top >= r.top - 2 && b.bottom <= r.bottom + 2 &&
      b.top >= fit.top && b.bottom <= fit.bottom + 2 &&
      strips.every(s => s.height > 0 && s.top >= fit.top && s.bottom <= fit.bottom + 2) &&
      (!square || (Math.abs(b.width - b.height) <= 2 && b.width >= target - 5)) &&
      (square || (b.height >= r.height - 4 && b.width >= r.width - used - 4));
  }, { selector, square }), { timeout: 10_000 }).toBe(true);
}

test("captured pieces stay tiny and 2D fullscreen fits both player strips across screen sizes", async ({ page }) => {
  test.setTimeout(70_000);
  await page.goto("/#/game/visually-impaired?view=2d");
  // Real captures on both sides, including three identical pawns for Black.
  await page.getByLabel(/Paste PGN to import/i).fill("1. e4 d5 2. exd5 Qxd5 3. c4 Qxc4 4. d4 Qxd4");
  await page.getByRole("button", { name: /Import PGN/i }).click();
  await expect(page.getByRole("group", { name: /Captured pieces: 3/ })).toBeVisible();
  await expect(page.getByRole("group", { name: /Your captured pieces: 1/ })).toBeVisible();
  await expect(page.locator(".vc-capture-count")).toHaveText("×3");
  const checkIcons = async () => {
    for (const box of await page.locator(".vc-cap-icon").evaluateAll(els => els.map(el => {
      const { width, height } = el.getBoundingClientRect();
      return { width, height };
    }))) {
      expect(box.width).toBeGreaterThan(0);
      expect(box.width).toBeLessThanOrEqual(19);
      expect(box.height).toBeLessThanOrEqual(19);
    }
  };
  await checkIcons();
  await page.getByRole("tab", { name: "Access", exact: true }).click();
  // Native fullscreen, then the app's built-in fallback on devices that reject it.
  for (const viewport of [{width: 1440, height: 900}, {width: 390, height: 844}, {width: 844, height: 390}]) {
    await page.setViewportSize(viewport);
    await page.getByRole("button", { name: "Fullscreen", exact: true }).click();
    await expect(page.locator(".app-root")).toHaveAttribute("data-fullscreen-mode", "true");
    await expect(page.locator(".moves-card")).toBeVisible();
    await expect(page.locator(".assistance-card")).toBeHidden();
    await assertBoardFits(page, ".board-grid-container", true);
    await checkIcons();
    await page.getByRole("button", { name: "Hide Moves", exact: true }).click();
    await expect(page.locator(".moves-card")).toBeHidden();
    await assertBoardFits(page, ".board-grid-container", true);
    await page.getByRole("button", { name: "Show Moves", exact: true }).click();
    await page.getByRole("button", { name: "Exit Fullscreen", exact: true }).click();
    await expect(page.locator(".app-root")).toHaveAttribute("data-fullscreen-mode", "false");
  }
});

test("3D canvas fills the available fullscreen board row in both orientations", async ({ page }) => {
  test.setTimeout(70_000);
  await page.goto("/#/game/normal?view=3d");
  const supported = await page.evaluate(() => {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  });
  test.skip(!supported, "WebGL unavailable in this test browser");
  await expect(page.locator(".vc-board-3d-container canvas")).toBeVisible({ timeout: 20_000 });
  for (const viewport of [{width: 1440, height: 900}, {width: 390, height: 844}, {width: 844, height: 390}]) {
    await page.setViewportSize(viewport);
    await page.getByRole("button", { name: "Fullscreen", exact: true }).click();
    await expect(page.locator(".app-root")).toHaveAttribute("data-fullscreen-mode", "true");
    await assertBoardFits(page, ".vc-board-3d-container", false);
    await page.getByRole("button", { name: "Top-Down", exact: true }).click();
    await expect(page.locator(".vc-board-3d-container")).toHaveAttribute("data-camera-preset", "top-down");
    await page.getByRole("button", { name: "Hide Moves", exact: true }).click();
    await assertBoardFits(page, ".vc-board-3d-container", false);
    await page.getByRole("button", { name: "Show Moves", exact: true }).click();
    await page.getByRole("button", { name: "Exit Fullscreen", exact: true }).click();
    await expect(page.locator(".app-root")).toHaveAttribute("data-fullscreen-mode", "false");
  }
});
