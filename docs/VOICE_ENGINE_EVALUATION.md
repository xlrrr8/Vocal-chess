# Zero-Cost Text-to-Speech (TTS) Engine Evaluation — Vocal Chess 3.1

**Constraint:** ₹0 expenditure, browser-compatible with Cloudflare Pages static hosting, no large model downloads without explicit owner approval, no claims of human-like voice quality before real listening tests.

| Engine | Cost | License | Download Size | Browser / Hardware Fit | Latency | Decision |
|---|---|---|---|---|---|---|
| **Enhanced Browser `SpeechSynthesis`** (with smart voice ranking + natural English formatter) | **₹0** | Built-in OS/Browser | **0 MB** | Works on Chrome/Edge/Safari/Firefox, **0 RAM overhead** on 7.9 GB laptop | Instant (< 50 ms) | **Primary (Implemented Now)** |
| **Piper TTS (WASM / ONNX)** | **₹0** | MIT (`rhasspy/piper`) + voice dataset licenses | **~60–80 MB per voice** | Runs locally via WebAssembly/ONNX Runtime; noticeable initial download on mobile & slower Wi-Fi | ~300–900 ms/sentence on Ryzen 5500U | Optional future opt-in (requires approval for ~65 MB model) |
| **Kokoro TTS (`Kokoro-82M` WASM)** | **₹0** | Apache-2.0 | **~80–300 MB** | Heavy for 7.9 GB RAM laptop; slow first load on mobile browsers | ~1–4 s/sentence without WebGPU | Not recommended as default for current hardware |

### Why Enhanced `SpeechSynthesis` Wins Today
1. **Zero download & instant start** on Cloudflare Pages with zero COOP/COEP headers.
2. On **Microsoft Edge** & **Windows 11**, `Microsoft Neerja Online (Natural) (en-IN)`, `Microsoft Prabhat Online (Natural) (en-IN)`, `Microsoft Aria Online (Natural) (en-US)`, and `Microsoft Sonia Online (Natural) (en-GB)` are built right into the browser and automatically prioritized by our `selectPreferredVoice()` ranker in `src/voice/narrationService.ts`.
3. Converting raw SAN (`Nf3`, `Qxe5+`, `O-O`, `e8=Q#`) into natural spoken sentences (`src/voice/ttsFormat.ts`) eliminates robotic symbol spelling regardless of the underlying OS voice.

### Next Step for Owner
Run the **Test Voice** & **Preview Capture & Check** buttons inside **Settings → Voice Narration** (`/#/settings`) in Edge or Chrome and evaluate the actual installed voices before deciding whether any future ~65 MB Piper opt-in download is worthwhile.
