// Bounded, cancellation-safe, stale-state-aware generic AgentOrchestrator.
// Executes deterministic plans -> read-only/validated tools -> fact verification
// -> structured AgentResponse with full execution trace.

import { SessionMemory } from "./memory";
import { AgentRegistry, ToolRegistry } from "./registry";
import { DEFAULT_EXECUTION_LIMITS } from "./types";
import type {
  AgentExecutionTrace,
  AgentPlanStep,
  AgentResponse,
  ExecutionLimits,
  FactVerifier,
  IntentRouter,
  ToolResult,
} from "./types";

export interface OrchestratorConfig<TState, TIntent extends { kind: string }> {
  agents: AgentRegistry<TState, TIntent>;
  tools: ToolRegistry;
  router: IntentRouter<TState, TIntent>;
  memory: SessionMemory;
  factVerifier?: FactVerifier<TState>;
  limits?: Partial<ExecutionLimits>;
  getFingerprint: (state: TState) => string;
}

export interface HandleInputOptions<TState> {
  input: string;
  state: TState;
  getCurrentState: () => TState;
  signal?: AbortSignal;
  verbosity?: "concise" | "normal" | "simple";
}

function makeTimeoutError(): Error {
  const err = new Error("Agent task timed out");
  err.name = "TimeoutError";
  return err;
}

export class AgentOrchestrator<TState, TIntent extends { kind: string }> {
  private readonly agents: AgentRegistry<TState, TIntent>;
  private readonly tools: ToolRegistry;
  private readonly router: IntentRouter<TState, TIntent>;
  private readonly memory: SessionMemory;
  private readonly factVerifier?: FactVerifier<TState>;
  private readonly limits: ExecutionLimits;
  private readonly getFingerprint: (state: TState) => string;

  private activeController: AbortController | null = null;
  private reqCounter = 0;

  constructor(config: OrchestratorConfig<TState, TIntent>) {
    this.agents = config.agents;
    this.tools = config.tools;
    this.router = config.router;
    this.memory = config.memory;
    this.factVerifier = config.factVerifier;
    this.limits = { ...DEFAULT_EXECUTION_LIMITS, ...config.limits };
    this.getFingerprint = config.getFingerprint;
  }

  /** Cancel any in-flight agent task safely. */
  cancelActive(): void {
    if (this.activeController) {
      this.activeController.abort();
      this.activeController = null;
    }
  }

  getMemorySnapshot() {
    return this.memory.snapshot();
  }

  clearMemory(): void {
    this.memory.clear();
  }

  async handle(options: HandleInputOptions<TState>): Promise<AgentResponse> {
    const startedAt = Date.now();
    const requestId = `req-${++this.reqCounter}`;
    const startFingerprint = this.getFingerprint(options.state);
    const memorySnapshot = this.memory.snapshot();

    // Prevent concurrent agent executions from racing or corrupting state.
    this.cancelActive();
    const controller = new AbortController();
    this.activeController = controller;

    const onExternalAbort = () => controller.abort();
    if (options.signal) {
      if (options.signal.aborted) controller.abort();
      else options.signal.addEventListener("abort", onExternalAbort, { once: true });
    }

    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.limits.timeoutMs);

    const steps: AgentPlanStep[] = [];
    const toolsCalled: string[] = [];
    const delegatedAgents: string[] = [];
    let toolCallsUsed = 0;
    let timedOut = false;

    const intent = this.router.route(options.input, options.state, memorySnapshot);
    steps.push({ id: "route", description: `Route intent: ${intent.kind}`, status: "completed" });

    const agent = this.agents.findForIntent(intent);
    if (!agent) {
      clearTimeout(timeoutHandle);
      if (options.signal) options.signal.removeEventListener("abort", onExternalAbort);
      if (this.activeController === controller) this.activeController = null;
      return {
        ok: false,
        agentId: "orchestrator",
        intentKind: intent.kind,
        text: "I don't have a handler for that request yet.",
        groundedFacts: [],
        mutatesState: false,
        requiresConfirmation: false,
        stale: false,
        cancelled: false,
        error: "NO_AGENT",
      };
    }

    steps.push({ id: "select-agent", description: `Dispatch to ${agent.id}`, status: "completed" });
    this.memory.recordUser(options.input, startFingerprint, intent.kind);

    const callTool = async <TIn, TOut>(
      name: string,
      input: TIn
    ): Promise<ToolResult<TOut>> => {
      if (controller.signal.aborted) {
        return {
          ok: false,
          tool: name,
          error: "Task cancelled",
          groundedFacts: [],
        };
      }
      if (toolCallsUsed >= this.limits.maxToolCalls) {
        return {
          ok: false,
          tool: name,
          error: `Tool call limit exceeded (${this.limits.maxToolCalls})`,
          groundedFacts: [],
        };
      }
      const tool = this.tools.get<TIn, TOut>(name);
      if (!tool) {
        return {
          ok: false,
          tool: name,
          error: `Unknown tool: ${name}`,
          groundedFacts: [],
        };
      }

      toolCallsUsed++;
      toolsCalled.push(name);
      const step: AgentPlanStep = {
        id: `tool-${toolCallsUsed}`,
        description: `Execute tool ${name}`,
        toolName: name,
        status: "pending",
      };
      steps.push(step);

      try {
        const result = await tool.execute(input, {
          signal: controller.signal,
          stateFingerprint: startFingerprint,
        });
        step.status = result.ok ? "completed" : "failed";
        return result;
      } catch (error) {
        step.status = "failed";
        return {
          ok: false,
          tool: name,
          error: error instanceof Error ? error.message : "Tool execution failed",
          groundedFacts: [],
        };
      }
    };

    const makeCollaborate = (depth: number, visited: Set<string>) =>
      async (targetAgentId: string, subIntent: TIntent, subInput?: string): Promise<AgentResponse> => {
        if (controller.signal.aborted) {
          return {
            ok: false,
            agentId: targetAgentId,
            intentKind: subIntent.kind,
            text: "Delegated request cancelled.",
            groundedFacts: [],
            mutatesState: false,
            requiresConfirmation: false,
            stale: false,
            cancelled: true,
          };
        }
        if (depth >= this.limits.maxCollaborationDepth || visited.has(targetAgentId)) {
          return {
            ok: false,
            agentId: targetAgentId,
            intentKind: subIntent.kind,
            text: "Collaboration limit reached.",
            groundedFacts: [],
            mutatesState: false,
            requiresConfirmation: false,
            stale: false,
            cancelled: false,
            error: "COLLABORATION_LIMIT",
          };
        }
        const target = this.agents.get(targetAgentId);
        if (!target) {
          return {
            ok: false,
            agentId: targetAgentId,
            intentKind: subIntent.kind,
            text: `Agent not found: ${targetAgentId}`,
            groundedFacts: [],
            mutatesState: false,
            requiresConfirmation: false,
            stale: false,
            cancelled: false,
            error: "UNKNOWN_AGENT",
          };
        }

        delegatedAgents.push(targetAgentId);
        steps.push({
          id: `collab-${delegatedAgents.length}`,
          description: `Delegate ${subIntent.kind} to ${targetAgentId}`,
          status: "completed",
        });

        const nextVisited = new Set(visited);
        nextVisited.add(targetAgentId);

        return target.run({
          id: `${requestId}->${targetAgentId}`,
          rawInput: subInput ?? options.input,
          intent: subIntent,
          state: options.state,
          stateFingerprint: startFingerprint,
          signal: controller.signal,
          getCurrentFingerprint: () => this.getFingerprint(options.getCurrentState()),
          verbosity: options.verbosity ?? "normal",
          maxToolCalls: this.limits.maxToolCalls,
          collaborationDepth: depth + 1,
          callTool,
          collaborate: makeCollaborate(depth + 1, nextVisited),
          memorySnapshot,
        });
      };

    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        const onAbort = () => {
          reject(timedOut ? makeTimeoutError() : Object.assign(new Error("Cancelled"), { name: "AbortError" }));
        };
        if (controller.signal.aborted) {
          onAbort();
          return;
        }
        controller.signal.addEventListener("abort", onAbort, { once: true });
      });

      const rootVisited = new Set<string>([agent.id]);
      const runPromise = agent.run({
        id: requestId,
        rawInput: options.input,
        intent,
        state: options.state,
        stateFingerprint: startFingerprint,
        signal: controller.signal,
        getCurrentFingerprint: () => this.getFingerprint(options.getCurrentState()),
        verbosity: options.verbosity ?? "normal",
        maxToolCalls: this.limits.maxToolCalls,
        collaborationDepth: 0,
        callTool,
        collaborate: makeCollaborate(0, rootVisited),
        memorySnapshot,
      });

      const response = await Promise.race([runPromise, timeoutPromise]);

      // Reject stale recommendations if the underlying state changed during async tool execution.
      const latestFingerprint = this.getFingerprint(options.getCurrentState());
      const stale = latestFingerprint !== startFingerprint;

      if (stale && response.ok && !response.mutatesState) {
        const trace: AgentExecutionTrace = {
          requestId,
          agentId: agent.id,
          intentKind: intent.kind,
          steps,
          toolsCalled,
          delegatedAgents,
          durationMs: Date.now() - startedAt,
          staleRejected: true,
          factVerified: false,
          groundedMode: "deterministic-template",
        };
        return {
          ...response,
          ok: false,
          stale: true,
          text: "The board changed while I was analyzing. Please ask again for the new position.",
          spokenText: "The board changed. Please ask again.",
          groundedFacts: [],
          data: undefined,
          trace,
        };
      }

      // Deterministic fact verification guard.
      const factCheck = this.factVerifier
        ? this.factVerifier.verify(response, options.state)
        : { valid: true, issues: [] };

      steps.push({
        id: "verify",
        description: "Verify response facts",
        status: factCheck.valid ? "completed" : "failed",
      });

      const finalResponse: AgentResponse = factCheck.valid
        ? {
            ...response,
            stale: false,
            factCheck,
            trace: {
              requestId,
              agentId: agent.id,
              intentKind: intent.kind,
              steps,
              toolsCalled,
              delegatedAgents,
              durationMs: Date.now() - startedAt,
              staleRejected: false,
              factVerified: true,
              groundedMode: "deterministic-template",
            },
          }
        : {
            ...response,
            ok: false,
            stale: false,
            text:
              response.groundedFacts.length > 0
                ? response.groundedFacts.join(" ")
                : "I could not verify that explanation against the current position.",
            factCheck,
            trace: {
              requestId,
              agentId: agent.id,
              intentKind: intent.kind,
              steps,
              toolsCalled,
              delegatedAgents,
              durationMs: Date.now() - startedAt,
              staleRejected: false,
              factVerified: false,
              groundedMode: "deterministic-template",
            },
          };

      if (finalResponse.ok && finalResponse.text) {
        this.memory.recordAgent({
          text: finalResponse.text,
          simpleText: finalResponse.simpleText,
          agentId: agent.id,
          intentKind: intent.kind,
          topic: finalResponse.topic,
          entity: finalResponse.entity,
          stateFingerprint: latestFingerprint,
          groundedFacts: finalResponse.groundedFacts,
        });
      }

      return finalResponse;
    } catch (error) {
      const isCancelled = (error as Error)?.name === "AbortError" || controller.signal.aborted;
      return {
        ok: false,
        agentId: agent.id,
        intentKind: intent.kind,
        text: isCancelled
          ? "Request cancelled."
          : "Sorry, I hit an error while analyzing that request.",
        groundedFacts: [],
        mutatesState: false,
        requiresConfirmation: false,
        stale: false,
        cancelled: isCancelled,
        error: error instanceof Error ? error.message : "ORCHESTRATOR_ERROR",
        trace: {
          requestId,
          agentId: agent.id,
          intentKind: intent.kind,
          steps,
          toolsCalled,
          delegatedAgents,
          durationMs: Date.now() - startedAt,
          staleRejected: false,
          factVerified: false,
          groundedMode: "deterministic-template",
        },
      };
    } finally {
      clearTimeout(timeoutHandle);
      if (options.signal) options.signal.removeEventListener("abort", onExternalAbort);
      if (this.activeController === controller) {
        this.activeController = null;
      }
    }
  }
}
