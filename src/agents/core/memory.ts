// Bounded session memory store tracking conversation turns, active topic/entity,
// last grounded explanation, and state fingerprint for contextual follow-ups.

import type { AgentMessage, MemorySnapshot } from "./types";

export class SessionMemory {
  private readonly maxTurns: number;
  private turns: AgentMessage[] = [];
  private lastTopic: string | null = null;
  private lastEntity: string | null = null;
  private lastAgentId: string | null = null;
  private lastResponseText: string | null = null;
  private lastSimpleText: string | null = null;
  private lastGroundedFacts: string[] = [];
  private lastStateFingerprint: string | null = null;
  private seq = 0;

  constructor(maxTurns = 20) {
    this.maxTurns = Math.max(2, maxTurns);
  }

  recordUser(input: string, stateFingerprint: string, intentKind?: string): AgentMessage {
    const msg: AgentMessage = {
      id: `m-${++this.seq}`,
      role: "user",
      text: input,
      intentKind,
      stateFingerprint,
      timestamp: Date.now(),
    };
    this.push(msg);
    return msg;
  }

  recordAgent(params: {
    text: string;
    simpleText?: string;
    agentId: string;
    intentKind: string;
    topic?: string;
    entity?: string;
    stateFingerprint: string;
    groundedFacts?: string[];
  }): AgentMessage {
    const msg: AgentMessage = {
      id: `m-${++this.seq}`,
      role: "agent",
      text: params.text,
      simpleText: params.simpleText,
      agentId: params.agentId,
      intentKind: params.intentKind,
      topic: params.topic,
      entity: params.entity,
      stateFingerprint: params.stateFingerprint,
      groundedFacts: params.groundedFacts ? [...params.groundedFacts] : undefined,
      timestamp: Date.now(),
    };
    this.push(msg);
    this.lastAgentId = params.agentId;
    this.lastResponseText = params.text;
    this.lastSimpleText = params.simpleText ?? null;
    this.lastGroundedFacts = params.groundedFacts ? [...params.groundedFacts] : [];
    this.lastStateFingerprint = params.stateFingerprint;
    if (params.topic) this.lastTopic = params.topic;
    if (params.entity) this.lastEntity = params.entity;
    return msg;
  }

  snapshot(): MemorySnapshot {
    return {
      turns: this.turns.slice(),
      lastTopic: this.lastTopic,
      lastEntity: this.lastEntity,
      lastAgentId: this.lastAgentId,
      lastResponseText: this.lastResponseText,
      lastSimpleText: this.lastSimpleText,
      lastGroundedFacts: this.lastGroundedFacts.slice(),
      lastStateFingerprint: this.lastStateFingerprint,
    };
  }

  clear(): void {
    this.turns = [];
    this.lastTopic = null;
    this.lastEntity = null;
    this.lastAgentId = null;
    this.lastResponseText = null;
    this.lastSimpleText = null;
    this.lastGroundedFacts = [];
    this.lastStateFingerprint = null;
  }

  private push(msg: AgentMessage): void {
    this.turns.push(msg);
    if (this.turns.length > this.maxTurns) {
      this.turns = this.turns.slice(this.turns.length - this.maxTurns);
    }
  }
}
