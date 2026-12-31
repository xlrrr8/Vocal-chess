// Deterministic chess fact verifier.
// Checks that move/square tokens asserted by an agent response exist in the
// verified grounded facts or legal/history move sets (blocks fabricated claims).

import { Chess } from "chess.js";
import type { AgentResponse, FactCheckResult, FactVerifier } from "../core/types";
import type { ChessStateSnapshot } from "./types";

// Matches SAN-like move claims (e.g., "Nf3", "Qxd5+", "O-O") that look like explicit moves.
const SAN_TOKEN_RE = /\b(?:O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?)\b/g;

export class ChessFactVerifier implements FactVerifier<ChessStateSnapshot> {
  verify(response: AgentResponse, state: ChessStateSnapshot): FactCheckResult {
    // Non-ok, cancelled, stale, or control responses skip SAN checks.
    if (!response.ok || response.cancelled || response.stale) {
      return { valid: true, issues: [] };
    }

    const text = response.text || "";
    const claimedTokens = text.match(SAN_TOKEN_RE);
    if (!claimedTokens || claimedTokens.length === 0) {
      return { valid: true, issues: [] };
    }

    // Build set of allowed SAN tokens from grounded facts + legal moves + history.
    const allowed = new Set<string>();
    const stripDecor = (s: string) => s.replace(/[+#!?]+$/g, "");

    for (const fact of response.groundedFacts) {
      const factTokens = fact.match(SAN_TOKEN_RE) || [];
      for (const tok of factTokens) allowed.add(stripDecor(tok));
    }

    try {
      const g = new Chess(state.fen);
      for (const m of g.moves()) allowed.add(stripDecor(m));
    } catch {
      // Ignore invalid FEN.
    }

    for (const h of state.history) {
      allowed.add(stripDecor(h.san));
    }

    const issues: string[] = [];
    for (const token of claimedTokens) {
      const clean = stripDecor(token);
      if (!allowed.has(clean)) {
        issues.push(`Ungrounded move token "${token}" not found in tool facts, history, or legal moves.`);
      }
    }

    return {
      valid: issues.length === 0,
      issues,
    };
  }
}
