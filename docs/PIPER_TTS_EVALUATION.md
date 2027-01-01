# Experimental Piper Neural TTS Evaluation — Vocal Chess 3.2

**Decision:** Keep **Enhanced Browser `SpeechSynthesis`** as the zero-download default, and provide an **opt-in `PiperTtsAdapter`** (`src/voice/piperAdapter.ts`) ready for local or future CDN neural speech **without** bundling or auto-downloading 63 MB model binaries.

| Factor | Verified Assessment |
|---|---|
| **Expenditure** | **₹0** (self-hosted / local MIT runtime) |
| **Runtime License** | MIT (`rhasspy/piper`) |
| **Candidate Voices** | `en_US-lessac-medium` (~63 MB), `en_GB-alba-medium` (~63 MB) |
| **Memory Footprint** | ~180 MB RAM while loaded (manageable on `7.9 GB` RAM laptop if explicitly opted in) |
| **Expected Latency** | ~`300–800 ms` per short chess phrase on CPU (`Ryzen 5 5500U`) |
| **Pronunciation Readiness** | `src/voice/ttsFormat.ts` already expands `Nf3` → *"knight to F three"*, `Qxe5+` → *"queen captures on E five. Your king is in check."* before sending text to Piper or `SpeechSynthesis` |
| **Git & Cloudflare Safety** | **0 MB** committed to Git; falls back automatically to Browser `SpeechSynthesis` when `VITE_PIPER_TTS_URL` is unset or unreachable |
| **Adoption Gate** | Owner must listen to actual audio samples (move, capture+check, coaching tip) before enabling Piper by default |
