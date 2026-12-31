// Factory assembling the complete deterministic, tool-grounded Chess Agent System.

import type { EngineProvider } from "../../engine/types";
import { SessionMemory } from "../core/memory";
import { AgentOrchestrator } from "../core/orchestrator";
import { AgentRegistry, ToolRegistry } from "../core/registry";
import { accessibilityAgent, analysisAgent, coachingAgent, gameplayAgent } from "./agents";
import { createChessTools } from "./chessTools";
import type { EvaluationCache } from "./chessTools";
import { ChessFactVerifier } from "./factVerifier";
import { ChessIntentRouter } from "./intentRouter";
import type { ChessIntent, ChessStateSnapshot } from "./types";

export interface ChessAgentSystem {
  orchestrator: AgentOrchestrator<ChessStateSnapshot, ChessIntent>;
  tools: ToolRegistry;
  agents: AgentRegistry<ChessStateSnapshot, ChessIntent>;
  memory: SessionMemory;
  evalCache: EvaluationCache;
  router: ChessIntentRouter;
}

export function createChessOrchestrator(
  getEngine: () => EngineProvider | null
): ChessAgentSystem {
  const toolRegistry = new ToolRegistry();
  const { tools, evalCache } = createChessTools(getEngine);
  for (const tool of tools) {
    toolRegistry.register(tool);
  }

  const agentRegistry = new AgentRegistry<ChessStateSnapshot, ChessIntent>();
  agentRegistry.register(gameplayAgent);
  agentRegistry.register(analysisAgent);
  agentRegistry.register(coachingAgent);
  agentRegistry.register(accessibilityAgent);

  const memory = new SessionMemory(20);
  const router = new ChessIntentRouter();
  const factVerifier = new ChessFactVerifier();

  const orchestrator = new AgentOrchestrator<ChessStateSnapshot, ChessIntent>({
    agents: agentRegistry,
    tools: toolRegistry,
    router,
    memory,
    factVerifier,
    limits: {
      maxSteps: 4,
      maxToolCalls: 6,
      timeoutMs: 8000,
    },
    getFingerprint: (state) => `${state.fen}|${state.history.length}|${state.playerColor}`,
  });

  return {
    orchestrator,
    tools: toolRegistry,
    agents: agentRegistry,
    memory,
    evalCache,
    router,
  };
}
