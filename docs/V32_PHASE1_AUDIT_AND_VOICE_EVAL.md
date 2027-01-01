# Vocal Chess 3.2 — Phase 1 UI Audit, Product Identity & Neural Voice Evaluation

**Branch:** `vocal-chess-v32-premium` (branched from `vocal-chess-ui-ux` @ `bfb1666`; `main` @ `v3.0.0` untouched)  
**Constraint:** **₹0 expenditure**, no large model downloads, no database or credential changes, no copy of Chess.com or Lichess branding.

---

## 1. Honest Audit of Why V3.1 Failed Visual Quality Review

| Area | Concrete Root Cause in V3.1 | How V3.2 Solves It |
|---|---|---|
| **CSS Architecture** | Three stacked layers (`tokens.css` + ~2,200-line legacy `styles.css` + `v31-overrides.css` with `!important` patches) caused conflicting colors, specificity bugs, and uneven padding. | Clean, standalone design tokens per direction — **zero legacy `styles.css` inheritance** on the new gameplay shell. |
| **Vertical Chrome Bloat** | Global sticky voice bar (`56px`) + game header bar (`54px`) + Opponent strip + Player strip ate ~200px before the board, squeezing the board on `1280×720` laptops. | Single slim navigation system (`60px` vertical icon rail in *Atelier*, single `48px` top ribbon in *Instrument*, serene single header in *Sanctuary*) → **dramatically larger chessboard above the fold**. |
| **Right-Rail Visual Noise** | Four mismatched stacked cards (`Chess Coach` + `Moves` + `PGN` + `LearningPracticePanel`) competed for attention equally. | Calm single-column **Notation Ledger + Voice/Coach focus dock**, moving secondary tools (PGN, Settings, Analysis) into clean drawers/tabs. |
| **Chess Piece Craft** | V3.1 inline SVG pieces used simple geometric strokes lacking authentic Staunton balance, curve weight, lighting, and base shading. | Crafted **multi-bezier studio-lit Staunton SVG pieces** (`src/prototypes/premiumPieces.tsx`) with sculpted knight manes, crown pearls, bishop mitre cuts, linear lighting gradients, chamfered weighted bases, and grounded contact shadows — 100% original vector art. |
| **Generic Palette** | Standard indigo-on-charcoal (`#5b6ef5` / `#0f1117`) felt like a generic SaaS dashboard rather than a distinctive chess instrument. | Original **“Studio Quiet, Tournament Crisp”** identity with warm *Atelier* (walnut/ivory/brass), matte *Instrument* (graphite/silver/signal-sage), or serene *Sanctuary* (mineral sage/cream). |

---

## 2. Three Interactive Phase 1 Prototypes (`/#/prototypes`)

1. **Direction A — `ATELIER` (Warm Editorial Chess Club):** Warm ivory/espresso tones, classic `Georgia` display serif, burnished brass accent, walnut-and-linen board, `60px` vertical icon rail, monumental square board, open notation ledger.
2. **Direction B — `INSTRUMENT` (Precision Braun-inspired Studio):** Matte graphite / anodized silver-chalk, signal sage-teal accent, sharp `4px` radii, single `48px` status ribbon, vertical eval gauge bar, maximum board real estate, `tabular-nums` notation sheet.
3. **Direction C — `SANCTUARY` (Calm Accessibility-First Studio):** Velvety mineral slate / sage-cream, rounded `16px` tactile surfaces, oversized `50px` voice button, warm spoken coach dock, high-legibility coordinates — designed to serve all 4 accessibility modes gracefully.

Every prototype runs live `chess.js` move logic, Light/Dark switching, and adapts cleanly across Desktop (`1440×900`), Laptop (`1280×720`), Tablet (`768×1024`), and Mobile (`390×844`).

---

## 3. Natural English Narration Evaluation: Enhanced Web Speech vs. Piper vs. Kokoro

| Criterion | Enhanced Browser `SpeechSynthesis` | **Piper TTS (WASM / ONNX)** | **Kokoro-82M (WASM / ONNX)** |
|---|---|---|---|
| **Cost** | **₹0** | **₹0** | **₹0** |
| **License** | Built-in OS / Browser | **MIT** (`rhasspy/piper`) + voice-specific permissive licenses (e.g. CC0/MIT/LibriTTS) | **Apache-2.0** |
| **Download Size** | **0 MB** | **~60–75 MB** per quantized ONNX voice (`en_US-lessac-medium`, `en_GB-alba-medium`) | **~80–310 MB** (int8 vs fp32) |
| **Hardware Fit (`Ryzen 5 5500U`, `7.9 GB RAM`)** | Instant, **0 extra RAM** | Smooth CPU synthesis (~`300–800 ms` per short chess sentence; ~`180 MB` RAM while loaded) | Heavy without WebGPU (`~1.5–4 s`/sentence CPU; ~`600 MB–1.2 GB` RAM — risky on `~0.9 GB` free RAM!) |
| **Voice Naturalness** | Varies heavily by OS/browser (`Microsoft Neerja/Prabhat/Aria/Sonia Online Natural` on Edge sound noticeably better than desktop SAPI5 voices) | Consistent, warm, neural-quality speech on **every** browser/OS — **zero robotic SAPI5 fallback** | Very high naturalness, best prosody among open weights |
| **Cloudflare Pages Static Fit** | Zero extra headers or assets | Needs chunked HuggingFace/R2 CDN fetch + IndexedDB cache (**never** commit 70 MB binary to Git!) | Large download hurts mobile first load; WebGPU support inconsistent |
| **Recommendation** | **Default Tier 1** (already implemented in `ttsFormat.ts` + `narrationService.ts`) | **Best Opt-In Tier 2** for Phase 2+ (*only* with explicit owner approval for external CDN download & IndexedDB caching) | **Defer** until WebGPU laptops are standard or server-side free GPU exists |

*Zero large models have been installed or downloaded in Phase 1. Human-like voice quality is NOT claimed until actual owner listening tests are completed.*

---

## 4. Next Step — Stop & Review Gate

Phase 1 stops here. No production code, `Game.tsx`, `main`, database, or API credentials have been modified.  
Please open the deployed V3.2 preview, test **A · Atelier**, **B · Instrument**, and **C · Sanctuary** (in both **Dark** and **Light** modes), and tell us:
1. Which direction (**A**, **B**, **C**, or a hybrid) should become the **full Vocal Chess 3.2 design system**?
2. Any tweaks to piece proportions, colors, board size, or control placement?
3. Whether you want to stay on **Enhanced Browser SpeechSynthesis** or approve designing an optional **Piper WASM** download toggle later.
