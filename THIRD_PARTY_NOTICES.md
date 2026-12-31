# Third-Party Notices

This document records third-party software notices, licenses, and corresponding
source availability for Vocal Chess 2.0. It does **not** relicense the Vocal
Chess application itself.

---

## Stockfish WASM (`stockfish@19.0.2` — Lite Single-Threaded)

- **Component:** `stockfish-19-lite-single.js` and `stockfish-19-lite-single.wasm`
- **Role:** Optional/primary local browser chess engine executed inside an
  isolated, unmodified Web Worker communicating exclusively via the standard
  UCI text protocol (`uci`, `isready`, `setoption`, `position`, `go`, `stop`).
- **License:** GNU General Public License v3.0 (**GPL-3.0**)
- **Full License Text:** Distributed alongside the engine assets at
  `public/stockfish/Copying.txt` (dev) and `dist/stockfish/Copying.txt` (build),
  and inside `node_modules/stockfish/Copying.txt`.
- **Modifications:** **None.** The prebuilt `lite-single` binary and JS loader
  are copied verbatim from the official pinned `stockfish@19.0.2` npm package
  (`sha512-07S8KS41u7LbhlI3cgdl//zeJtBk9/ul3Q2FId9gWXNRXCoNn3D+iURp8DxYDEZtXhrx8lk6MeZR/jg46/eKIA==`).
- **Maintainer / Copyright:**
  - Stockfish.js WASM wrapper: Nathan Rugg (`nmrugg`) and Chess.com contributors
  - Stockfish C++ chess engine: The Stockfish developers (see upstream `AUTHORS`)
- **Corresponding Source Availability:**
  - Stockfish.js source (v19.0.2): https://github.com/nmrugg/stockfish.js
  - Official Stockfish C++ source: https://github.com/official-stockfish/Stockfish
  - npm package: https://www.npmjs.com/package/stockfish
- **Compliance Note:**
  Because Stockfish is licensed under **GPL-3.0**, anyone redistributing a built
  copy of this application containing Stockfish WASM must preserve the GPL-3.0
  license notice (`Copying.txt`), copyright attribution, and corresponding
  source availability for the Stockfish component. Consult qualified legal
  counsel before any closed-source or commercial redistribution to confirm your
  distribution model's exact GPL-3.0 obligations.

---

## Vosk Offline Speech Recognition (Optional Local Server)

- **Component:** Python `vosk` library + `vosk-model-small-en-in-0.4` (loaded
  externally at runtime; not bundled into the frontend).
- **License:** Apache License 2.0
- **Source:** https://github.com/alphacep/vosk-api and https://alphacephei.com/vosk/models

---

## Core Frontend & Backend Libraries

All remaining npm dependencies (`react`, `react-dom`, `react-router-dom`,
`chess.js`, `express`, `multer`, `dotenv`, `vite`, `typescript`,
`concurrently`, `@vitejs/plugin-react-swc`) are installed via `npm` under their
respective permissive licenses (MIT / BSD-2-Clause / ISC / Apache-2.0) as
recorded in `package-lock.json`.
