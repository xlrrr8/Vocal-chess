# Vocal Chess 4.0 — 3D Prototype & Voice Benchmark Report

**Branch:** `vocal-chess-v4-3d` (branched cleanly from V3.2 `5082b69`)  
**Expenditure:** **₹0** (zero paid APIs, billing, or proprietary assets)

---

## 1. Bundle Split & Lazy Loading

| Artifact | Size (raw) | Size (gzip) | Loading Behavior |
|---|---:|---:|---|
| `dist/assets/index-*.js` (main app, 2D mode) | 544.49 kB | **172.70 kB** | Loaded upfront (+2.07 kB gzip vs V3.2) |
| `dist/assets/ChessBoard3D-*.js` (Three.js + R3F + Drei + PBR engine) | 931.75 kB | **256.79 kB** | **Lazy-loaded only when 3D view is activated** |
| `dist/assets/index-*.css` | 87.15 kB | **18.20 kB** | Shared styles |
| External 3D models / HDRIs / textures | **0 kB** | **0 kB** | 100% procedural PBR & shared geometries |

## 2. Runtime Performance (Headless Chromium + SwiftShader Software WebGL)

Captured by `scripts/capture-v4-3d.mjs` with **zero console errors (`[]`)** and **zero horizontal overflow** across all 8 viewports:

| Scenario | Viewport | Canvas Size | Quality Tier | Avg rAF Interval | JS Heap |
|---|---:|---:|---|---:|---:|
| Royal Wood Dark (`1. e4 e5 2. Nf3 Nc6 3. Bb5`) | 1440×900 | 778×543 | `high` | 27.2 ms | 19.6 MB |
| Royal Wood Light | 1440×900 | 778×543 | `high` | 14.6 ms | 19.6 MB |
| Marble + Royal (Gold Trim) | 1440×900 | 778×543 | `high` | 66.9 ms | 19.6 MB |
| Midnight + Modern (Diagonal, Glass/Titanium) | 1440×900 | 778×543 | `high` | 15.3 ms | 19.6 MB |
| High-Contrast + Accessible | 1440×900 | 778×543 | `high` | 127.0 ms | 19.6 MB |
| Laptop (`classic` view) | 1280×720 | 736×413 | `high` | 14.5 ms | 19.6 MB |
| Mobile (`classic` view) | 390×844 | 352×357 | `lite` | 14.7 ms | 16.3 MB |

> **Honest Note:** `frameloop="demand"` drops idle GPU/CPU usage to ~0% when no camera drag or piece animation is running. Software SwiftShader WebGL takes longer on heavy top-down shadow sweeps (`616 ms` burst); physical GPUs render dramatically faster.

## 3. Narration Audio Samples & Neural TTS Evaluation

Real audible English `.wav` baseline samples generated locally via Windows SAPI (`System.Speech`, zero download, ₹0) and saved in `docs/audio-samples/`:

| File | Voice | Synthesis Latency | Size | Spoken Text |
|---|---|---:|---:|---|
| `01-opening-nf3.wav` | Microsoft David Desktop (`en-US`) | 189 ms | 202.8 kB | "White moves knight to F three, developing smoothly toward the center." |
| `02-capture-check.wav` | Microsoft David Desktop (`en-US`) | 30 ms | 195.1 kB | "The queen captures on E five. Your king is in check." |
| `03-castling.wav` | Microsoft David Desktop (`en-US`) | 37 ms | 216.0 kB | "You have castled kingside, tucking your king safely behind the pawns." |
| `04-checkmate.wav` | Microsoft David Desktop (`en-US`) | 35 ms | 227.4 kB | "Queen to H four. Checkmate. Black wins the game." |

### Honest Neural TTS Status
- **Baseline (verified audible above):** Windows SAPI (`Microsoft David Desktop`) is a classic concatenative desktop voice — clear and fast (`30–189 ms`), **not** a neural voice.
- **Piper (`rhasspy/piper`, MIT):** Implemented as opt-in endpoint adapter (`src/voice/piperAdapter.ts`, `VITE_PIPER_TTS_URL`). Requires ~63 MB ONNX voice model & local/self-hosted runtime (~180 MB RAM, ~300–800 ms CPU latency). No binary is bundled in Git.
- **Recommended Neural Upgrade — Kokoro-82M (`kokoro-js`, Apache 2.0):** Runs 100% client-side in WebGPU/WASM (~80 MB quantized ONNX, zero backend server required). Recommended as an explicit opt-in user download toggle in the next iteration so users who want zero download keep fast Browser `SpeechSynthesis`.

## 4. Captured Media Evidence
- **9 Real Screenshots:** `docs/screenshots/v4-3d/`
- **Real Gameplay Video:** `docs/videos/v4-3d-gameplay.webm`
- **4 Real Audible WAV Samples:** `docs/audio-samples/`
