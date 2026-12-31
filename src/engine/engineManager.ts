// Engine lifecycle manager with Web Worker isolation, timeouts, cancellation,
// crash recovery, synchronous fallback, and a pluggable Stockfish WASM slot.

import { findBestMoveDetailed } from "../ChessEngine";
import { StockfishWasmProvider } from "./stockfishProvider";
import type {
  EngineBackendKind,
  EngineEvalRequest,
  EngineEvalResult,
  EngineProvider,
  EngineScore,
} from "./types";

const DEFAULT_TIMEOUT_MS = 6000;

function toEngineScore(scoreCp: number, mateIn: number | null): EngineScore {
  return mateIn !== null
    ? { type: "mate", value: mateIn }
    : { type: "cp", value: Math.round(scoreCp) };
}

function makeAbortError(): Error {
  const err = new Error("Engine evaluation cancelled");
  err.name = "AbortError";
  return err;
}

/** Synchronous fallback provider used when Web Workers are unavailable or fail. */
export class SyncMinimaxProvider implements EngineProvider {
  readonly kind: EngineBackendKind = "minimax-sync";

  async init(): Promise<void> {
    // Nothing to initialize.
  }

  async evaluate(request: EngineEvalRequest): Promise<EngineEvalResult> {
    if (request.signal?.aborted) throw makeAbortError();
    const started = Date.now();
    const result = findBestMoveDetailed(
      request.fen,
      request.depth,
      request.budgetMs ?? 800
    );
    return {
      bestMove: result.bestMove,
      score: toEngineScore(result.scoreCp, result.mateIn),
      depth: result.depth,
      pv: result.pv,
      backend: this.kind,
      elapsedMs: Date.now() - started,
    };
  }

  cancel(): void {
    // Sync calls finish immediately.
  }

  dispose(): void {
    // Nothing to clean up.
  }
}

interface PendingRequest {
  resolve: (value: EngineEvalResult) => void;
  reject: (reason: unknown) => void;
  timer: number;
  cleanupAbort?: () => void;
}

/** Web Worker Minimax provider with timeout, cancellation, and crash recovery. */
export class WorkerMinimaxProvider implements EngineProvider {
  readonly kind: EngineBackendKind = "minimax-worker";
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private disposed = false;

  async init(): Promise<void> {
    if (this.disposed) throw new Error("Engine provider is disposed");
    if (this.worker) return;
    if (typeof Worker === "undefined") {
      throw new Error("Web Workers are not supported in this environment");
    }

    const worker = new Worker(new URL("./minimax.worker.ts", import.meta.url), {
      type: "module",
    });

    worker.onmessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || typeof msg.id !== "number") return;
      const entry = this.pending.get(msg.id);
      if (!entry) return;

      this.pending.delete(msg.id);
      window.clearTimeout(entry.timer);
      entry.cleanupAbort?.();

      if (msg.type === "result" && msg.result) {
        entry.resolve(msg.result as EngineEvalResult);
      } else if (msg.type === "cancelled") {
        entry.reject(makeAbortError());
      } else if (msg.type === "error") {
        entry.reject(new Error(String(msg.error || "Worker evaluation error")));
      }
    };

    worker.onerror = () => {
      this.rejectAll(new Error("Engine worker crashed"));
      this.terminateWorker();
    };

    this.worker = worker;
  }

  async evaluate(request: EngineEvalRequest): Promise<EngineEvalResult> {
    if (request.signal?.aborted) throw makeAbortError();
    if (!this.worker) {
      await this.init();
    }
    const worker = this.worker;
    if (!worker) throw new Error("Engine worker unavailable");

    const id = this.nextId++;
    const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    return new Promise<EngineEvalResult>((resolve, reject) => {
      const onAbort = () => {
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        window.clearTimeout(entry.timer);
        try {
          worker.postMessage({ id, type: "cancel" });
        } catch {
          // Ignore post-terminate errors.
        }
        entry.reject(makeAbortError());
      };

      const timer = window.setTimeout(() => {
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        entry.cleanupAbort?.();
        // Terminate and recycle stuck worker so future requests remain responsive.
        this.terminateWorker();
        entry.reject(new Error("Engine evaluation timed out"));
      }, timeoutMs);

      let cleanupAbort: (() => void) | undefined;
      if (request.signal) {
        request.signal.addEventListener("abort", onAbort, { once: true });
        cleanupAbort = () => request.signal?.removeEventListener("abort", onAbort);
      }

      this.pending.set(id, { resolve, reject, timer, cleanupAbort });

      worker.postMessage({
        id,
        type: "evaluate",
        fen: request.fen,
        depth: request.depth,
        budgetMs: request.budgetMs ?? 1200,
      });
    });
  }

  cancel(): void {
    const worker = this.worker;
    for (const [id, entry] of this.pending.entries()) {
      window.clearTimeout(entry.timer);
      entry.cleanupAbort?.();
      try {
        worker?.postMessage({ id, type: "cancel" });
      } catch {
        // Ignore.
      }
      entry.reject(makeAbortError());
    }
    this.pending.clear();
  }

  dispose(): void {
    this.disposed = true;
    this.cancel();
    this.terminateWorker();
  }

  private rejectAll(error: Error): void {
    for (const entry of this.pending.values()) {
      window.clearTimeout(entry.timer);
      entry.cleanupAbort?.();
      entry.reject(error);
    }
    this.pending.clear();
  }

  private terminateWorker(): void {
    if (!this.worker) return;
    try {
      this.worker.terminate();
    } catch {
      // Ignore.
    }
    this.worker = null;
  }
}

export type StockfishFactory = () => EngineProvider;

let registeredStockfishFactory: StockfishFactory | null = () =>
  new StockfishWasmProvider();

/**
 * Override or disable the default Stockfish WASM adapter (useful for tests
 * or fallback validation).
 */
export function registerStockfishFactory(factory: StockfishFactory | null): void {
  registeredStockfishFactory = factory;
}

/**
 * Resilient engine manager that prefers Stockfish 19 Lite Single-Threaded WASM
 * (isolated Web Worker), then falls back to Minimax Web Worker, and finally
 * synchronous Minimax if Web Workers are unavailable.
 */
export class EngineManager implements EngineProvider {
  private primary: EngineProvider | null = null;
  private secondary: EngineProvider | null = null;
  private fallback = new SyncMinimaxProvider();
  private activeKind: EngineBackendKind = "minimax-sync";

  get kind(): EngineBackendKind {
    return this.activeKind;
  }

  async init(): Promise<void> {
    if (this.primary) return;

    const candidates: EngineProvider[] = [];
    if (registeredStockfishFactory && typeof Worker !== "undefined" && typeof WebAssembly !== "undefined") {
      candidates.push(registeredStockfishFactory());
    }
    if (typeof Worker !== "undefined") {
      candidates.push(new WorkerMinimaxProvider());
    }

    for (const candidate of candidates) {
      try {
        await candidate.init();
        if (!this.primary) {
          this.primary = candidate;
          this.activeKind = candidate.kind;
        } else {
          this.secondary = candidate;
        }
      } catch {
        candidate.dispose();
      }
    }

    if (!this.primary) {
      this.activeKind = this.fallback.kind;
    }
  }

  async evaluate(request: EngineEvalRequest): Promise<EngineEvalResult> {
    if (!this.primary) {
      await this.init();
    }

    if (this.primary) {
      try {
        const result = await this.primary.evaluate(request);
        this.activeKind = result.backend;
        return result;
      } catch (error) {
        if ((error as Error)?.name === "AbortError") {
          throw error;
        }
        // Gracefully fall through to secondary Minimax worker or sync fallback.
      }
    }

    if (this.secondary) {
      try {
        const result = await this.secondary.evaluate(request);
        this.activeKind = result.backend;
        return result;
      } catch (error) {
        if ((error as Error)?.name === "AbortError") {
          throw error;
        }
      }
    }

    this.activeKind = this.fallback.kind;
    return this.fallback.evaluate(request);
  }

  cancel(): void {
    this.primary?.cancel();
    this.secondary?.cancel();
    this.fallback.cancel();
  }

  dispose(): void {
    this.primary?.dispose();
    this.primary = null;
    this.secondary?.dispose();
    this.secondary = null;
    this.fallback.dispose();
    this.activeKind = "minimax-sync";
  }
}
