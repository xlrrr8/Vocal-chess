// Global visual theme regression tests. No network, credentials, or browser required.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");

function preferences() {
  try {
    return require("../src/platform/preferences/preferencesStore.ts");
  } catch {
    // Node versions without built-in TypeScript support use the project's existing dev dependency.
    const ts = require("typescript");
    const source = read("src/platform/preferences/preferencesStore.ts");
    const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
    const mod = { exports: {} };
    new Function("module", "exports", js)(mod, mod.exports);
    return mod.exports;
  }
}

test("background preference is safe for existing accounts and persists an explicit opt-out", () => {
  const { createDefaultPreferences, sanitizePreferences, loadPreferences, savePreferences } = preferences();
  assert.equal(createDefaultPreferences().appearance.ambientBackground, true);
  assert.equal(sanitizePreferences({ appearance: { uiTheme: "light" } }).appearance.ambientBackground, true);
  assert.equal(sanitizePreferences({ appearance: { ambientBackground: false } }).appearance.ambientBackground, false);
  const data = new Map();
  const storage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const prefs = createDefaultPreferences();
  prefs.appearance.ambientBackground = false;
  savePreferences(prefs, "test", storage);
  assert.equal(loadPreferences("test", storage).appearance.ambientBackground, false);
  assert.match(read("src/platform/preferences/PreferencesContext.tsx"), /data-ambient-background/);
  assert.match(read("src/pages/SettingsPage.tsx"), /updateAppearance\(\{ ambientBackground: event.target.checked \}\)/);
});

test("theme is loaded globally, with local optimized assets and no remote URL", () => {
  const css = read("src/design-system/v4-atelier.css");
  assert.match(read("src/main.tsx"), /v4-atelier\.css/);
  assert.match(css, /\[data-theme="light"\]/);
  assert.match(css, /\[data-theme="dark"\]/);
  for (const name of ["atelier-ambient.webp", "atelier-ambient-mobile.webp", "atelier-ivory.webp", "atelier-ivory-mobile.webp"]) {
    const image = fs.readFileSync(path.join(root, "src/assets", name));
    assert.equal(image.toString("ascii", 8, 12), "WEBP");
    assert.ok(image.length < 100_000, name + " exceeds the wallpaper size budget");
    assert.ok(css.includes(name));
  }
  assert.doesNotMatch(css, /url\(["']?https?:/);
  assert.match(css, /pointer-events: none/);
  assert.match(css, /\.vc-layout/);
  assert.match(css, /\.mode-page/);
  assert.match(css, /\.app-root:not\(\[data-fullscreen-mode="true"\]\)/);
});

test("the backdrop is suppressed for fullscreen and accessibility preferences", () => {
  const css = read("src/design-system/v4-atelier.css");
  assert.match(css, /\.app-root\[data-fullscreen-mode="true"\]/);
  assert.match(css, /\.app-root\[data-game-mode="visually-impaired"\]/);
  assert.match(css, /html\[data-ambient-background="off"\] body::before/);
  assert.match(css, /html\[data-board-theme="high-contrast"\] body::before/);
  assert.match(css, /\(forced-colors: active\)/);
  assert.match(css, /\(prefers-reduced-motion: reduce\)/);
});

test("both left navigation variants share theme-specific art and honor the same opt-out", () => {
  const css = read("src/design-system/v4-atelier.css");
  assert.match(css, /\.vc-sidebar\s*\{\s*background-image: var\(--atelier-sidebar-scrim\), var\(--atelier-image-mobile\)/);
  assert.match(css, /\.v32-icon-rail\s*\{\s*background-image: var\(--atelier-rail-scrim\), var\(--atelier-image-mobile\)/);
  assert.match(css, /html\[data-ambient-background="off"\] :is\(\.vc-sidebar, \.v32-icon-rail\)/);
  assert.match(css, /html\[data-board-theme="high-contrast"\] :is\(\.vc-sidebar, \.v32-icon-rail\)/);
  assert.match(css, /body:has\(\.app-root\[data-game-mode="visually-impaired"\]\) \.v32-icon-rail/);
});
