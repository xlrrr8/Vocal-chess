// Provider-independent contracts for hybrid generative AI narration and optional
// model-assisted intent classification. Deterministic fallback is always the default.

export type IntelligenceMode = "offline" | "hybrid";

export type ModelLocality = "deterministic" | "local" | "browser-webgpu" | "remote-proxy";

export interface ModelCapabilities {
  structuredJson: boolean;
  intentClassification: boolean;
  groundedNarration: boolean;
  maxContextChars: number;
}

export interface ProviderBudget {
  maxRequestsPerMinute: number;
  maxRequestsPerDay: number;
  maxOutputTokens: number;
  timeoutMs: number;
}

export interface ModelProviderStatus {
  id: string;
  label: string;
  locality: ModelLocality;
  available: boolean;
  enabled: boolean;
  cooldownSeconds: number;
  remainingToday: number;
  lastError?: string;
  lastOutcome?: "none" | "ok" | "error";
  lastModelId?: string;
  lastHttpStatus?: number;
  lastErrorCode?: string;
  lastLatencyMs?: number;
}

export interface ModelGenerationRequest {
  task: "explain" | "classify_intent";
  systemPrompt: string;
  userPrompt: string;
  /** Verified structured facts that the model is strictly constrained to use. */
  groundedFacts: readonly string[];
  allowedMoves?: readonly string[];
  verbosity?: "simple" | "normal" | "concise";
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
}

export interface ModelGenerationResult {
  ok: boolean;
  text?: string;
  modelId: string;
  locality: ModelLocality;
  latencyMs: number;
  rateLimited?: boolean;
  retryAfterSeconds?: number;
  cancelled?: boolean;
  error?: string;
}

export interface ModelProvider {
  readonly id: string;
  readonly label: string;
  readonly locality: ModelLocality;
  readonly capabilities: ModelCapabilities;
  isAvailable(signal?: AbortSignal): Promise<boolean>;
  getStatus(): ModelProviderStatus;
  generate(request: ModelGenerationRequest): Promise<ModelGenerationResult>;
  cancel?(): void;
}
