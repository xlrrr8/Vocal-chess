// Domain-agnostic, UI-independent contracts for the reusable Agentic AI runtime.
// Contains zero chess- or React-specific imports so this layer can be extracted
// directly into a future AI Personalized Learning & Career Development Ecosystem.

export type AgentRole = string;

export interface ExecutionLimits {
  maxSteps: number;
  maxToolCalls: number;
  timeoutMs: number;
  maxCollaborationDepth: number;
}

export const DEFAULT_EXECUTION_LIMITS: ExecutionLimits = {
  maxSteps: 4,
  maxToolCalls: 6,
  timeoutMs: 8000,
  maxCollaborationDepth: 2,
};

export interface ToolResult<T = unknown> {
  ok: boolean;
  tool: string;
  data?: T;
  error?: string;
  groundedFacts: string[];
  cached?: boolean;
}

export interface ToolExecutionContext {
  signal: AbortSignal;
  stateFingerprint: string;
}

export interface Tool<TInput = unknown, TOutput = unknown> {
  readonly name: string;
  readonly description: string;
  readonly readOnly: boolean;
  execute(input: TInput, context: ToolExecutionContext): Promise<ToolResult<TOutput>>;
}

export interface AgentPlanStep {
  id: string;
  description: string;
  toolName?: string;
  status: "pending" | "completed" | "skipped" | "failed";
}

export interface AgentExecutionTrace {
  requestId: string;
  agentId: string;
  intentKind: string;
  steps: AgentPlanStep[];
  toolsCalled: string[];
  delegatedAgents: string[];
  durationMs: number;
  staleRejected: boolean;
  factVerified: boolean;
  groundedMode: "deterministic-template" | "model-narrated-fallback" | "model-narrated";
}

export interface FactCheckResult {
  valid: boolean;
  issues: string[];
}

export interface AgentMessage {
  id: string;
  role: "user" | "agent";
  text: string;
  agentId?: string;
  intentKind?: string;
  topic?: string;
  entity?: string;
  stateFingerprint: string;
  timestamp: number;
  groundedFacts?: string[];
  simpleText?: string;
}

export interface AgentRequest<TState = unknown, TIntent = { kind: string }> {
  id: string;
  rawInput: string;
  intent: TIntent;
  state: TState;
  stateFingerprint: string;
  signal: AbortSignal;
  getCurrentFingerprint: () => string;
  verbosity?: "concise" | "normal" | "simple";
  maxToolCalls: number;
  collaborationDepth: number;
  callTool: <TInput, TOutput>(name: string, input: TInput) => Promise<ToolResult<TOutput>>;
  collaborate: (targetAgentId: string, intent: TIntent, rawInput?: string) => Promise<AgentResponse>;
  memorySnapshot: MemorySnapshot;
}

export interface MemorySnapshot {
  turns: readonly AgentMessage[];
  lastTopic: string | null;
  lastEntity: string | null;
  lastAgentId: string | null;
  lastResponseText: string | null;
  lastSimpleText: string | null;
  lastGroundedFacts: readonly string[];
  lastStateFingerprint: string | null;
}

export interface AgentResponse<TData = unknown> {
  ok: boolean;
  agentId: string;
  intentKind: string;
  text: string;
  simpleText?: string;
  spokenText?: string;
  data?: TData;
  groundedFacts: string[];
  mutatesState: boolean;
  requiresConfirmation: boolean;
  stale: boolean;
  cancelled: boolean;
  error?: string;
  topic?: string;
  entity?: string;
  trace?: AgentExecutionTrace;
  factCheck?: FactCheckResult;
}

export interface Agent<TState = unknown, TIntent extends { kind: string } = { kind: string }, TData = unknown> {
  readonly id: string;
  readonly role: AgentRole;
  readonly description: string;
  readonly supportedIntents: readonly string[];
  canHandle(intent: TIntent): boolean;
  run(request: AgentRequest<TState, TIntent>): Promise<AgentResponse<TData>>;
}

export interface IntentRouter<TState, TIntent extends { kind: string }> {
  route(input: string, state: TState, memory: MemorySnapshot): TIntent;
}

export interface FactVerifier<TState> {
  verify(response: AgentResponse, state: TState): FactCheckResult;
}
