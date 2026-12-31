// Domain-agnostic ToolRegistry and AgentRegistry with duplicate protection.

import type { Agent, Tool } from "./types";

export class ToolRegistry {
  private readonly tools = new Map<string, Tool<any, any>>();

  register<TInput, TOutput>(tool: Tool<TInput, TOutput>): void {
    if (!tool.name || !tool.name.trim()) {
      throw new Error("Tool name must be non-empty");
    }
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool already registered: ${tool.name}`);
    }
    this.tools.set(tool.name, tool);
  }

  get<TInput = unknown, TOutput = unknown>(name: string): Tool<TInput, TOutput> | undefined {
    return this.tools.get(name);
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  list(options?: { readOnlyOnly?: boolean }): string[] {
    const entries = Array.from(this.tools.values());
    return entries
      .filter((tool) => (!options?.readOnlyOnly ? true : tool.readOnly))
      .map((tool) => tool.name);
  }
}

export class AgentRegistry<
  TState = unknown,
  TIntent extends { kind: string } = { kind: string }
> {
  private readonly agents = new Map<string, Agent<TState, TIntent, any>>();

  register(agent: Agent<TState, TIntent, any>): void {
    if (!agent.id || !agent.id.trim()) {
      throw new Error("Agent id must be non-empty");
    }
    if (this.agents.has(agent.id)) {
      throw new Error(`Agent already registered: ${agent.id}`);
    }
    this.agents.set(agent.id, agent);
  }

  get(id: string): Agent<TState, TIntent, any> | undefined {
    return this.agents.get(id);
  }

  findForIntent(intent: TIntent): Agent<TState, TIntent, any> | undefined {
    for (const agent of this.agents.values()) {
      if (agent.canHandle(intent)) return agent;
    }
    return undefined;
  }

  list(): Agent<TState, TIntent, any>[] {
    return Array.from(this.agents.values());
  }
}
