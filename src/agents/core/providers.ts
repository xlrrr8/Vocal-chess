// Concrete, zero-dependency ModelProvider adapters:
//   - DeterministicFallbackProvider (always available, offline, $0, zero hallucination)
//   - RemoteProxyModelProvider      (server-proxied POST /api/coach, secret isolated)
//   - OllamaLocalProvider           (optional local Ollama adapter; never auto-downloads)
//   - HybridModelService            (mode gating, budget, retries, fallback)

import type {
  IntelligenceMode,
  ModelCapabilities,
  ModelGenerationRequest,
  ModelGenerationResult,
  ModelProvider,
  ModelProviderStatus,
  ProviderBudget,
} from "./modelProvider";
import {
  TokenRequestBudget,
  buildMinimizedFacts,
  isOutputSafe,
  sanitizeUserInput,
} from "./promptGuard";

const DEFAULT_REMOTE_BUDGET: ProviderBudget = {
  maxRequestsPerMinute: 8,
  maxRequestsPerDay: 80,
  maxOutputTokens: 768,
  timeoutMs: 14000,
};

export class DeterministicFallbackProvider implements ModelProvider {
  readonly id = "deterministic";
  readonly label = "Deterministic (Offline)";
  readonly locality = "deterministic" as const;
  readonly capabilities: ModelCapabilities = {
    structuredJson: true,
    intentClassification: true,
    groundedNarration: true,
    maxContextChars: 4000,
  };

  async isAvailable(): Promise<boolean> {
    return true;
  }

  getStatus(): ModelProviderStatus {
    return {
      id: this.id,
      label: this.label,
      locality: this.locality,
      available: true,
      enabled: true,
      cooldownSeconds: 0,
      remainingToday: Number.POSITIVE_INFINITY,
    };
  }

  async generate(request: ModelGenerationRequest): Promise<ModelGenerationResult> {
    return {
      ok: true,
      text: request.groundedFacts.join(" "),
      modelId: "deterministic-template",
      locality: this.locality,
      latencyMs: 0,
    };
  }
}

export class RemoteProxyModelProvider implements ModelProvider {
  readonly id = "remote-proxy";
  readonly label = "Groq Proxy (Opt-in)";
  readonly locality = "remote-proxy" as const;
  readonly capabilities: ModelCapabilities = {
    structuredJson: true,
    intentClassification: true,
    groundedNarration: true,
    maxContextChars: 1200,
  };

  private readonly endpoint: string;
  private readonly budget: TokenRequestBudget;
  private readonly budgetConfig: ProviderBudget;
  private getAccessToken: () => string | undefined = () => undefined;
  private authRequired = false;
  private publicAiEnabled = false;
  private available = false;
  private lastError = "";
  private lastOutcome: "none" | "ok" | "error" = "none";
  private lastModelId = "";
  private lastHttpStatus: number | undefined;
  private lastErrorCode = "";
  private lastLatencyMs: number | undefined;
  private activeAbort: AbortController | null = null;

  constructor(endpoint = "/api/coach", budget: Partial<ProviderBudget> = {}) {
    this.endpoint = endpoint;
    this.budgetConfig = { ...DEFAULT_REMOTE_BUDGET, ...budget };
    this.budget = new TokenRequestBudget(this.budgetConfig);
  }

  setTokenGetter(fn: () => string | undefined): void {
    this.getAccessToken = fn;
  }

  isAuthRequired(): boolean {
    return this.authRequired;
  }

  isPublicAiDisabled(): boolean {
    return !this.publicAiEnabled && !this.available;
  }

  async isAvailable(signal?: AbortSignal): Promise<boolean> {
    try {
      const res = await fetch("/api/health", {
        signal: signal ?? AbortSignal.timeout(2500),
      });
      if (!res.ok) {
        this.available = false;
        this.lastError = "Backend unreachable";
        return false;
      }
      const data = (await res.json()) as {
        configured?: boolean;
        coachConfigured?: boolean;
        publicAiEnabled?: boolean;
        authRequired?: boolean;
      };
      this.authRequired = Boolean(data.authRequired);
      this.publicAiEnabled = data.publicAiEnabled !== false;
      this.available = Boolean(data.coachConfigured ?? data.configured);
      this.lastError = this.available
        ? ""
        : this.publicAiEnabled === false
          ? "Online AI disabled by server kill switch"
          : "API key not configured on backend";
      return this.available;
    } catch {
      this.available = false;
      this.lastError = "Backend offline";
      return false;
    }
  }

  getStatus(): ModelProviderStatus {
    return {
      id: this.id,
      label: this.label,
      locality: this.locality,
      available: this.available,
      enabled: this.available,
      cooldownSeconds: this.budget.getCooldownSeconds(),
      remainingToday: this.budget.getRemainingToday(),
      lastOutcome: this.lastOutcome,
      ...(this.lastModelId ? { lastModelId: this.lastModelId } : {}),
      ...(typeof this.lastHttpStatus === "number" ? { lastHttpStatus: this.lastHttpStatus } : {}),
      ...(this.lastErrorCode ? { lastErrorCode: this.lastErrorCode } : {}),
      ...(typeof this.lastLatencyMs === "number" ? { lastLatencyMs: this.lastLatencyMs } : {}),
      ...(this.lastError ? { lastError: this.lastError } : {}),
    };
  }

  cancel(): void {
    this.activeAbort?.abort();
    this.activeAbort = null;
  }

  async generate(request: ModelGenerationRequest): Promise<ModelGenerationResult> {
    const started = Date.now();
    const budgetCheck = this.budget.canRequest();
    if (!budgetCheck.allowed) {
      return {
        ok: false,
        modelId: this.id,
        locality: this.locality,
        latencyMs: 0,
        rateLimited: true,
        retryAfterSeconds: budgetCheck.retryAfterSeconds,
        error: `Budget limit (${budgetCheck.reason})`,
      };
    }

    const sanitizedPrompt = sanitizeUserInput(request.userPrompt, 300);
    if (sanitizedPrompt.suspicious) {
      this.lastError = "Filtered suspicious prompt pattern";
    }
    const minimizedFacts = buildMinimizedFacts(request.groundedFacts, 10, 900);

    const controller = new AbortController();
    this.activeAbort = controller;
    const onExternalAbort = () => controller.abort();
    if (request.signal) {
      if (request.signal.aborted) controller.abort();
      else request.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
    const timer = setTimeout(() => controller.abort(), this.budgetConfig.timeoutMs);

    try {
      const accessToken = this.getAccessToken();
      if (this.authRequired && !accessToken) {
        this.lastError = "Sign in with a verified account for online AI";
        return {
          ok: false,
          modelId: this.id,
          locality: this.locality,
          latencyMs: 0,
          error: this.lastError,
        };
      }
      this.budget.recordRequest();
      const res = await fetch(this.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        signal: controller.signal,
        body: JSON.stringify({
          task: request.task,
          userInput: sanitizedPrompt.text,
          groundedFacts: minimizedFacts,
          allowedMoves: (request.allowedMoves || []).slice(0, 60),
          verbosity: request.verbosity ?? "normal",
        }),
      });

      const raw = await res.text();
      let payload: Record<string, unknown> = {};
      if (raw) {
        try {
          payload = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          payload = {};
        }
      }

      if (res.status === 429) {
        const retry = Number(payload.retryAfter || res.headers.get("Retry-After") || 60);
        const safeRetry = Number.isFinite(retry) ? Math.max(1, Math.min(3600, retry)) : 60;
        this.budget.applyCooldown(safeRetry);
        this.lastError = `Rate limited (${safeRetry}s)`;
        return {
          ok: false,
          modelId: this.id,
          locality: this.locality,
          latencyMs: Date.now() - started,
          rateLimited: true,
          retryAfterSeconds: safeRetry,
          error: "Rate limit reached",
        };
      }

      if (!res.ok) {
        const codeStr = typeof payload.code === "string" ? payload.code : "";
        const upStatus = typeof payload.upstreamStatus === "number" ? ` (Groq ${payload.upstreamStatus})` : "";
        const upCode = typeof payload.upstreamCode === "string" ? ` ${payload.upstreamCode}` : "";
        const diag = `${payload.error || `HTTP ${res.status}`}${codeStr ? ` [${codeStr}]` : ""}${upStatus}${upCode}`.trim();
        this.lastOutcome = "error";
        this.lastHttpStatus = res.status;
        this.lastErrorCode = codeStr || `HTTP_${res.status}`;
        this.lastLatencyMs = Date.now() - started;
        this.lastError = diag;
        return {
          ok: false,
          modelId: this.id,
          locality: this.locality,
          latencyMs: this.lastLatencyMs,
          error: this.lastError,
        };
      }

      const text = typeof payload.text === "string" ? payload.text.trim() : "";
      if (!isOutputSafe(text)) {
        this.lastOutcome = "error";
        this.lastHttpStatus = res.status;
        this.lastErrorCode = "UNSAFE_MODEL_OUTPUT";
        this.lastLatencyMs = Date.now() - started;
        this.lastError = "Rejected unsafe model output";
        return {
          ok: false,
          modelId: this.id,
          locality: this.locality,
          latencyMs: this.lastLatencyMs,
          error: this.lastError,
        };
      }

      this.available = true;
      this.lastOutcome = "ok";
      this.lastHttpStatus = res.status;
      this.lastErrorCode = "";
      this.lastModelId = String(payload.model || "groq-proxy");
      this.lastLatencyMs = Date.now() - started;
      this.lastError = "";
      return {
        ok: true,
        text,
        modelId: this.lastModelId,
        locality: this.locality,
        latencyMs: this.lastLatencyMs,
      };
    } catch (error) {
      const cancelled =
        (error as Error)?.name === "AbortError" ||
        Boolean(request.signal?.aborted) ||
        controller.signal.aborted;
      this.lastError = cancelled ? "Cancelled" : "Network or timeout error";
      return {
        ok: false,
        modelId: this.id,
        locality: this.locality,
        latencyMs: Date.now() - started,
        cancelled,
        error: this.lastError,
      };
    } finally {
      clearTimeout(timer);
      if (request.signal) request.signal.removeEventListener("abort", onExternalAbort);
      if (this.activeAbort === controller) this.activeAbort = null;
    }
  }
}

export class OllamaLocalProvider implements ModelProvider {
  readonly id = "ollama-local";
  readonly label = "Ollama Local (Optional)";
  readonly locality = "local" as const;
  readonly capabilities: ModelCapabilities = {
    structuredJson: true,
    intentClassification: true,
    groundedNarration: true,
    maxContextChars: 2000,
  };

  private readonly baseUrl: string;
  private readonly model: string;
  private available = false;
  private lastError = "Not checked";

  constructor(baseUrl = "http://127.0.0.1:11434", model = "qwen2.5:3b") {
    this.baseUrl = baseUrl;
    this.model = model;
  }

  async isAvailable(signal?: AbortSignal): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/tags`, {
        signal: signal ?? AbortSignal.timeout(1500),
      });
      this.available = res.ok;
      this.lastError = res.ok ? "" : "Ollama not running";
      return res.ok;
    } catch {
      this.available = false;
      this.lastError = "Ollama not installed or not running";
      return false;
    }
  }

  getStatus(): ModelProviderStatus {
    return {
      id: this.id,
      label: this.label,
      locality: this.locality,
      available: this.available,
      enabled: this.available,
      cooldownSeconds: 0,
      remainingToday: Number.POSITIVE_INFINITY,
      ...(this.lastError ? { lastError: this.lastError } : {}),
    };
  }

  async generate(request: ModelGenerationRequest): Promise<ModelGenerationResult> {
    const started = Date.now();
    try {
      const res = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: request.signal ?? AbortSignal.timeout(12000),
        body: JSON.stringify({
          model: this.model,
          stream: false,
          format: "json",
          messages: [
            { role: "system", content: request.systemPrompt },
            {
              role: "user",
              content: JSON.stringify({
                question: sanitizeUserInput(request.userPrompt, 300).text,
                facts: buildMinimizedFacts(request.groundedFacts, 10, 900),
              }),
            },
          ],
        }),
      });
      if (!res.ok) {
        return {
          ok: false,
          modelId: this.model,
          locality: this.locality,
          latencyMs: Date.now() - started,
          error: `Ollama HTTP ${res.status}`,
        };
      }
      const data = (await res.json()) as { message?: { content?: string } };
      const text = data.message?.content?.trim() || "";
      if (!isOutputSafe(text)) {
        return {
          ok: false,
          modelId: this.model,
          locality: this.locality,
          latencyMs: Date.now() - started,
          error: "Unsafe output rejected",
        };
      }
      return {
        ok: true,
        text,
        modelId: this.model,
        locality: this.locality,
        latencyMs: Date.now() - started,
      };
    } catch (error) {
      return {
        ok: false,
        modelId: this.model,
        locality: this.locality,
        latencyMs: Date.now() - started,
        cancelled: (error as Error)?.name === "AbortError",
        error: "Ollama unavailable",
      };
    }
  }
}

export class HybridModelService {
  private mode: IntelligenceMode = "offline";
  private readonly fallback = new DeterministicFallbackProvider();
  private readonly remote: ModelProvider;

  constructor(remote: ModelProvider = new RemoteProxyModelProvider()) {
    this.remote = remote;
  }

  getMode(): IntelligenceMode {
    return this.mode;
  }

  setMode(mode: IntelligenceMode): void {
    this.mode = mode;
    if (mode === "offline") {
      this.remote.cancel?.();
    }
  }

  cancel(): void {
    this.remote.cancel?.();
  }

  setTokenGetter(fn: () => string | undefined): void {
    if (this.remote instanceof RemoteProxyModelProvider) {
      this.remote.setTokenGetter(fn);
    }
  }

  async checkRemoteAvailability(signal?: AbortSignal): Promise<boolean> {
    return this.remote.isAvailable(signal);
  }

  getStatus(): ModelProviderStatus {
    if (this.mode === "offline") {
      return this.fallback.getStatus();
    }
    return this.remote.getStatus();
  }

  async generate(request: ModelGenerationRequest): Promise<ModelGenerationResult> {
    if (this.mode === "offline") {
      return this.fallback.generate(request);
    }

    const remoteResult = await this.remote.generate(request);
    if (remoteResult.ok && remoteResult.text) {
      return remoteResult;
    }

    if (remoteResult.cancelled) {
      return remoteResult;
    }

    // Transparent, reliable fallback to deterministic facts on any error/429/timeout.
    const fb = await this.fallback.generate(request);
    return {
      ...fb,
      error: remoteResult.error,
      rateLimited: remoteResult.rateLimited,
      retryAfterSeconds: remoteResult.retryAfterSeconds,
    };
  }
}
