// Stockfish 19 Lite Single-Threaded WASM Web Worker adapter (GPL-3.0).
// Communicates strictly via the standard UCI text protocol against the
// unmodified static worker bundle served from /stockfish/stockfish-19-lite-single.js.

import {
  normalizeScoreToWhite,
  parseUciBestMoveLine,
  parseUciInfoLine,
} from "./uciParser";
import type {
  EngineBackendKind,
  EngineCandidateLine,
  EngineEvalRequest,
  EngineEvalResult,
  EngineProvider,
  EngineScore,
} from "./types";

const INIT_TIMEOUT_MS = 12000;
const READY_TIMEOUT_MS = 8000;
const DEFAULT_SEARCH_TIMEOUT_MS = 10000;
const STOP_DRAIN_MS = 1200;

function makeAbortError(): Error {
  const err = new Error("Stockfish evaluation cancelled");
  err.name = "AbortError";
  return err;
}

function resolveWorkerUrl(): string {
  const base =
    typeof import.meta !== "undefined" &&
    import.meta.env &&
    typeof import.meta.env.BASE_URL === "string"
      ? import.meta.env.BASE_URL
      : "/";
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  return `${normalizedBase}stockfish/stockfish-19-lite-single.js`;
}

function sideToMoveFromFen(fen: string): "w" | "b" {
  const part = fen.split(" ")[1];
  return part === "b" ? "b" : "w";
}

interface ActiveSearch {
  sideToMove: "w" | "b";
  startedAt: number;
  bestDepth: number;
  bestScore: EngineScore;
  bestPv: string[];
  multiPv: number;
  lines: Map<number, { depth: number; score: EngineScore; pv: string[] }>;
  timer: number;
  resolve: (result: EngineEvalResult) => void;
  reject: (reason: unknown) => void;
  cleanupAbort?: () => void;
  cancelled: boolean;
}

export class StockfishWasmProvider implements EngineProvider {
  readonly kind: EngineBackendKind = "stockfish-wasm";

  private worker: Worker | null = null;
  private ready = false;
  private disposed = false;
  private initializing: Promise<void> | null = null;
  private activeSearch: ActiveSearch | null = null;
  private lineListeners = new Set<(line: string) => void>();
  private lastSkillLevel: number | null = null;
  private lastMultiPv: number | null = null;
  private queue: Promise<void> = Promise.resolve();

  async init(): Promise<void> {
    if (this.disposed) throw new Error("Stockfish provider is disposed");
    if (this.ready && this.worker) return;
    if (this.initializing) return this.initializing;

    this.initializing = this.bootstrapWorker().finally(() => {
      this.initializing = null;
    });
    return this.initializing;
  }

  private async bootstrapWorker(): Promise<void> {
    if (typeof Worker === "undefined") {
      throw new Error("Web Workers are not supported");
    }
    if (typeof WebAssembly === "undefined") {
      throw new Error("WebAssembly is not supported");
    }

    this.terminateWorker();

    const worker = new Worker(resolveWorkerUrl());
    this.worker = worker;

    worker.onmessage = (event: MessageEvent) => {
      const line = String(event.data ?? "").trim();
      if (!line) return;
      for (const listener of Array.from(this.lineListeners)) {
        listener(line);
      }
      this.handleSearchLine(line);
    };

    worker.onerror = () => {
      const err = new Error("Stockfish worker crashed");
      if (this.activeSearch) {
        const s = this.activeSearch;
        this.activeSearch = null;
        window.clearTimeout(s.timer);
        s.cleanupAbort?.();
        s.reject(err);
      }
      this.terminateWorker();
    };

    try {
      this.send("uci");
      await this.waitForToken("uciok", INIT_TIMEOUT_MS);
      this.send("setoption name Hash value 16");
      this.send("isready");
      await this.waitForToken("readyok", READY_TIMEOUT_MS);
      this.ready = true;
      this.lastSkillLevel = null;
    } catch (error) {
      this.terminateWorker();
      throw error;
    }
  }

  private waitForToken(token: string, timeoutMs: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const onLine = (line: string) => {
        if (line === token || line.startsWith(`${token} `)) {
          cleanup();
          resolve();
        }
      };
      const timer = window.setTimeout(() => {
        cleanup();
        reject(new Error(`Stockfish timed out waiting for ${token}`));
      }, timeoutMs);
      const cleanup = () => {
        window.clearTimeout(timer);
        this.lineListeners.delete(onLine);
      };
      this.lineListeners.add(onLine);
    });
  }

  private send(command: string): void {
    this.worker?.postMessage(command);
  }

  private handleSearchLine(line: string): void {
    const search = this.activeSearch;
    if (!search) return;

    if (line.startsWith("info string CRITICAL ERROR")) {
      this.activeSearch = null;
      window.clearTimeout(search.timer);
      search.cleanupAbort?.();
      this.terminateWorker();
      search.reject(new Error(line));
      return;
    }

    if (line.startsWith("info ")) {
      const parsed = parseUciInfoLine(line);
      if (!parsed) return;
      if (parsed.score) {
        const slot = parsed.multipv ?? 1;
        const depth = parsed.depth ?? search.bestDepth;
        const normalized = normalizeScoreToWhite(parsed.score, search.sideToMove);
        const existing = search.lines.get(slot);
        if (!existing || depth >= existing.depth) {
          search.lines.set(slot, {
            depth,
            score: normalized,
            pv: parsed.pv?.length ? parsed.pv : existing?.pv ?? [],
          });
        }
        if (slot === 1 && depth >= search.bestDepth) {
          search.bestDepth = depth;
          search.bestScore = normalized;
          if (parsed.pv?.length) search.bestPv = parsed.pv;
        }
      } else if (parsed.pv?.length && (parsed.multipv ?? 1) === 1 && (parsed.depth ?? 0) >= search.bestDepth) {
        search.bestPv = parsed.pv;
      }
      return;
    }

    if (line.startsWith("bestmove")) {
      const best = parseUciBestMoveLine(line);
      if (!best) return;

      this.activeSearch = null;
      window.clearTimeout(search.timer);
      search.cleanupAbort?.();

      if (search.cancelled) {
        search.reject(makeAbortError());
        return;
      }

      const candidates: EngineCandidateLine[] | undefined =
        search.multiPv > 1 && search.lines.size > 0
          ? Array.from(search.lines.entries())
              .sort(([a], [b]) => a - b)
              .map(([multipv, data]) => ({
                multipv,
                bestMove: data.pv[0] || (multipv === 1 ? best.bestMove || "" : ""),
                score: data.score,
                depth: data.depth,
                pv: data.pv,
              }))
              .filter((lineItem) => lineItem.bestMove.length >= 4)
          : undefined;

      search.resolve({
        bestMove: best.bestMove,
        score: search.bestScore,
        depth: search.bestDepth,
        pv: search.bestPv,
        ...(candidates?.length ? { candidates } : {}),
        backend: this.kind,
        elapsedMs: Math.round(performance.now() - search.startedAt),
      });
    }
  }

  async evaluate(request: EngineEvalRequest): Promise<EngineEvalResult> {
    if (this.disposed) throw new Error("Stockfish provider is disposed");
    if (request.signal?.aborted) throw makeAbortError();

    // Serialize UCI commands so only one `go` command runs at a time.
    const run = async (): Promise<EngineEvalResult> => {
      if (request.signal?.aborted) throw makeAbortError();

      if (this.activeSearch) {
        this.cancel();
        await this.waitForIdle(STOP_DRAIN_MS);
      }

      if (!this.worker || !this.ready) {
        await this.init();
      }
      if (request.signal?.aborted) throw makeAbortError();

      const skill =
        typeof request.skillLevel === "number"
          ? Math.max(0, Math.min(20, Math.round(request.skillLevel)))
          : 20;
      const multiPv =
        typeof request.multiPv === "number"
          ? Math.max(1, Math.min(5, Math.round(request.multiPv)))
          : 1;

      if (this.lastSkillLevel !== skill || this.lastMultiPv !== multiPv) {
        if (this.lastSkillLevel !== skill) {
          this.send(`setoption name Skill Level value ${skill}`);
          this.lastSkillLevel = skill;
        }
        if (this.lastMultiPv !== multiPv) {
          this.send(`setoption name MultiPV value ${multiPv}`);
          this.lastMultiPv = multiPv;
        }
        this.send("isready");
        await this.waitForToken("readyok", READY_TIMEOUT_MS);
      }

      const sideToMove = sideToMoveFromFen(request.fen);
      const depth = Math.max(1, Math.min(18, Math.round(request.depth)));
      const movetime =
        typeof request.budgetMs === "number" && Number.isFinite(request.budgetMs)
          ? Math.max(100, Math.round(request.budgetMs))
          : 1500;
      const timeoutMs = request.timeoutMs ?? Math.max(DEFAULT_SEARCH_TIMEOUT_MS, movetime + 4000);

      return new Promise<EngineEvalResult>((resolve, reject) => {
        const startedAt = performance.now();

        const onAbort = () => {
          const current = this.activeSearch;
          if (!current) return;
          current.cancelled = true;
          this.send("stop");
          // Immediately resolve cancellation so caller doesn't block on engine drain.
          this.activeSearch = null;
          window.clearTimeout(current.timer);
          current.cleanupAbort?.();
          current.reject(makeAbortError());
        };

        const timer = window.setTimeout(() => {
          const current = this.activeSearch;
          if (!current) return;
          this.activeSearch = null;
          current.cleanupAbort?.();
          // Recycle worker if search stops responding.
          this.terminateWorker();
          current.reject(new Error("Stockfish evaluation timed out"));
        }, timeoutMs);

        let cleanupAbort: (() => void) | undefined;
        if (request.signal) {
          request.signal.addEventListener("abort", onAbort, { once: true });
          cleanupAbort = () => request.signal?.removeEventListener("abort", onAbort);
        }

        this.activeSearch = {
          sideToMove,
          startedAt,
          bestDepth: 0,
          bestScore: { type: "cp", value: 0 },
          bestPv: [],
          multiPv,
          lines: new Map(),
          timer,
          resolve,
          reject,
          cleanupAbort,
          cancelled: false,
        };

        this.send(`position fen ${request.fen}`);
        this.send(`go depth ${depth} movetime ${movetime}`);
      });
    };

    const resultPromise = this.queue.then(run, run);
    // Keep queue moving regardless of individual failure/cancellation.
    this.queue = resultPromise.then(
      () => undefined,
      () => undefined
    );
    return resultPromise;
  }

  private async waitForIdle(timeoutMs: number): Promise<void> {
    if (!this.worker || !this.ready) return;
    try {
      await this.waitForToken("bestmove", timeoutMs);
    } catch {
      // Safe best-effort sync via isready.
      this.send("isready");
      try {
        await this.waitForToken("readyok", 1000);
      } catch {
        this.terminateWorker();
      }
    }
  }

  cancel(): void {
    const search = this.activeSearch;
    if (!search) return;
    search.cancelled = true;
    try {
      this.send("stop");
    } catch {
      // Ignore.
    }
    this.activeSearch = null;
    window.clearTimeout(search.timer);
    search.cleanupAbort?.();
    search.reject(makeAbortError());
  }

  dispose(): void {
    this.disposed = true;
    this.cancel();
    this.terminateWorker();
  }

  private terminateWorker(): void {
    this.ready = false;
    this.lastSkillLevel = null;
    this.lastMultiPv = null;
    this.lineListeners.clear();
    if (!this.worker) return;
    try {
      this.worker.postMessage("quit");
    } catch {
      // Ignore.
    }
    try {
      this.worker.terminate();
    } catch {
      // Ignore.
    }
    this.worker = null;
  }
}
