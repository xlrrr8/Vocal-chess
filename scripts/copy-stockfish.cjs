// Copies the pinned Stockfish Lite Single-Threaded WASM files and GPL-3.0
// license text from node_modules/stockfish/ into public/stockfish/ so Vite
// serves them cleanly as unmodified static Worker assets in dev and prod builds.

const fs = require("node:fs");
const path = require("node:path");

const REPO_ROOT = path.resolve(__dirname, "..");
const SRC_DIR = path.join(REPO_ROOT, "node_modules", "stockfish");
const BIN_DIR = path.join(SRC_DIR, "bin");
const DEST_DIR = path.join(REPO_ROOT, "public", "stockfish");

const FILES = [
  { from: path.join(BIN_DIR, "stockfish-19-lite-single.js"), name: "stockfish-19-lite-single.js" },
  { from: path.join(BIN_DIR, "stockfish-19-lite-single.wasm"), name: "stockfish-19-lite-single.wasm" },
  { from: path.join(SRC_DIR, "Copying.txt"), name: "Copying.txt" },
];

function copyStockfishAssets() {
  if (!fs.existsSync(BIN_DIR)) {
    console.warn("[stockfish] node_modules/stockfish/bin not found; Minimax fallback remains active.");
    return false;
  }

  fs.mkdirSync(DEST_DIR, { recursive: true });
  let copied = 0;

  for (const file of FILES) {
    if (!fs.existsSync(file.from)) {
      console.warn(`[stockfish] Missing expected file: ${file.from}`);
      return false;
    }
    const dest = path.join(DEST_DIR, file.name);
    const srcStat = fs.statSync(file.from);
    const needsCopy = !fs.existsSync(dest) || fs.statSync(dest).size !== srcStat.size;
    if (needsCopy) {
      fs.copyFileSync(file.from, dest);
      copied++;
    }
  }

  console.log(
    copied > 0
      ? `[stockfish] Synced ${copied} unmodified lite-single asset(s) to public/stockfish/.`
      : "[stockfish] public/stockfish/ assets already up to date."
  );
  return true;
}

if (require.main === module) {
  const ok = copyStockfishAssets();
  if (!ok) process.exitCode = 1;
}

module.exports = { copyStockfishAssets };
