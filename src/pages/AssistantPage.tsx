import React, { useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Link } from "react-router-dom";
import AppShell from "../components/AppShell";
import { useAuth } from "../platform/auth/AuthContext";
import { usePreferences } from "../platform/preferences/PreferencesContext";
import { ChessConversationService } from "../agents/chess/conversationService";
import type { ModelProviderStatus } from "../agents/core/modelProvider";
import { loadLearningProfile } from "../learning/learningProfile";
import { loadSavedGame } from "../gamePersistence";
import { loadAccountMemory, summarizeMemoryForAgent } from "../platform/memory/accountMemory";

interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  text: string;
  verifiedFacts?: string;
  badge?: string;
}

const SUGGESTIONS = [
  "I'm new to chess. Why should I bring my knights out before moving my queen, and what should I watch for on the next turn?",
  "If I grab a free pawn but my opponent gets to attack my king, how do I decide whether the trade is worth it?",
  "I can push the pawn in front of my king two squares or develop a knight. Which is better here, and why?",
  "Explain that more simply",
  "How to castle",
  "Any threats?",
];

const AssistantPage: React.FC = () => {
  const { user, session, isAuthenticated } = useAuth();
  const { prefs, updateAiMode } = usePreferences();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const serviceRef = useRef<ChessConversationService | null>(null);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const userRef = useRef(user);
  userRef.current = user;
  const authRef = useRef(isAuthenticated);
  authRef.current = isAuthenticated;

  if (!serviceRef.current) {
    serviceRef.current = new ChessConversationService(() => null, {
      getAccessToken: () => (sessionRef.current?.mode === "supabase" ? sessionRef.current.accessToken : undefined),
      getMemoryFacts: () =>
        authRef.current ? summarizeMemoryForAgent(loadAccountMemory(userRef.current.id), 3) : [],
    });
  }

  const [providerStatus, setProviderStatus] = useState<ModelProviderStatus>(() =>
    serviceRef.current!.getStatus()
  );

  // Keep shared persisted AI mode synchronized across route navigation & reloads.
  useEffect(() => {
    const svc = serviceRef.current!;
    void svc.setMode(prefs.aiMode).then((status) => setProviderStatus(status));
  }, [prefs.aiMode]);

  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Hello! Ask naturally in your own words — including compound questions and follow-ups like \"Explain that more simply\" or \"Why?\". Responses are grounded in your active saved game via chess.js and verified tactical scans.",
      badge: "Rule-based semantic · Verified chess.js facts",
    },
  ]);

  useEffect(() => {
    document.title = "AI Assistant | Vocal Chess";
  }, []);

  const clearChat = () => {
    serviceRef.current?.clearMemory();
    setMessages([
      {
        id: `welcome_${Date.now()}`,
        role: "assistant",
        text: "Conversation memory cleared. Ask about chess concepts, your saved game position, or practice recommendations.",
        badge: "Rule-based semantic · Verified chess.js facts",
      },
    ]);
  };

  const ask = async (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    setMessages((prev) => [...prev, { id: `u_${Date.now()}`, role: "user", text }]);
    setInput("");
    setBusy(true);
    try {
      const saved = loadSavedGame();
      const game = new Chess();
      if (saved?.pgn) {
        try { game.loadPgn(saved.pgn, { strict: false }); } catch {}
      }
      const snap = {
        fen: game.fen(),
        history: game.history({ verbose: true }),
        mode: saved?.mode ?? ("beginner" as const),
        playerColor: saved?.settings.playerColor ?? ("w" as const),
        isAiMode: true,
        difficulty: saved?.settings.difficulty ?? ("easy" as const),
        hintsEnabled: true,
        paused: false,
        learningProfile: loadLearningProfile(),
      };
      const res = await serviceRef.current!.ask(text, snap, () => snap);
      setProviderStatus(serviceRef.current!.getStatus());
      const mem = isAuthenticated ? summarizeMemoryForAgent(loadAccountMemory(user.id), 2) : [];
      const memNote = mem.length && /practice|mistake/i.test(text) ? ` (Account memory: ${mem[0]})` : "";
      const methodLabel =
        res.provenance === "model-grounded"
          ? `AI guidance (${res.modelId || "Groq"}) · Checked vs board facts`
          : res.provenance === "clarification"
          ? "Clarification requested"
          : res.provenance === "rule-based-semantic"
          ? "Rule-based semantic · Verified board facts"
          : "Rule-based deterministic · Verified board facts";
      const fallbackTag =
        prefs.aiMode === "hybrid" && res.provenance !== "model-grounded" && res.fallbackReason
          ? ` · Fallback: ${res.fallbackReason}`
          : "";
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          text: `${res.text}${memNote}`,
          verifiedFacts: res.verifiedFactsSummary,
          badge: `${res.agentId} · ${methodLabel}${fallbackTag}`,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const statusText =
    prefs.aiMode === "offline"
      ? "Offline · Deterministic / Rule-based semantic"
      : providerStatus.lastOutcome === "ok"
        ? `Online AI Verified (${providerStatus.lastModelId || "Groq"})`
        : providerStatus.lastOutcome === "error"
          ? `Last model call failed — falling back offline (${providerStatus.lastError || "error"})`
          : providerStatus.available
            ? "Proxy Healthy · Online AI Ready (not yet called this session)"
            : providerStatus.lastError || "Online AI unavailable — falling back offline";

  return (
    <AppShell
      title="AI Chess Assistant"
      subtitle="Shared conversational orchestration with compound-question understanding, multi-turn memory, and verified board grounding."
    >
      <div className="assistant-workspace card pgn-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.84rem", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={prefs.aiMode === "hybrid"}
                onChange={(e) => updateAiMode(e.target.checked ? "hybrid" : "offline")}
              />
              Optional online AI phrasing (persists across modes &amp; sessions)
            </label>
            <span className="analysis-note" role="status" style={{ margin: 0 }}>
              Status: <strong>{statusText}</strong>
            </span>
          </div>
          <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={clearChat}>
            Clear Memory
          </button>
        </div>

        <div className="assistant-suggestions" role="group" aria-label="Suggested prompts">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" className="ghost-btn" onClick={() => void ask(s)}>
              {s}
            </button>
          ))}
        </div>

        <div className="assistant-chat-log" role="log" aria-live="polite" aria-label="AI Assistant conversation">
          {messages.map((m) => (
            <div key={m.id} className={`assistant-bubble assistant-${m.role}`}>
              <p>{m.text}</p>
              {m.verifiedFacts && (
                <p className="analysis-note" style={{ marginTop: 6, marginBottom: 4, borderTop: "1px solid var(--ds-border)", paddingTop: 5 }}>
                  <strong>Verified board facts (chess.js):</strong> {m.verifiedFacts}
                </p>
              )}
              {m.badge && <span className="assistant-badge">{m.badge}</span>}
            </div>
          ))}
          {busy && <p className="analysis-note">Checking position and learning profile...</p>}
        </div>

        <form
          className="coach-form"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(input);
          }}
        >
          <input
            aria-label="Ask the AI chess assistant"
            placeholder="Ask about openings, tradeoffs, tactics, or practice..."
            maxLength={240}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button type="submit" className="primary-btn" disabled={!input.trim() || busy} style={{ padding: "10px 22px", fontSize: "0.9rem" }}>
            Send
          </button>
        </form>

        <p className="analysis-note" style={{ marginTop: 10 }}>
          Voice input is always available in the top bar (or press <strong>Ctrl+M</strong>). For live Stockfish board evaluations and move hints, open{" "}
          <Link to="/game/beginner" style={{ color: "var(--ds-accent-text)" }}>Beginner Mode</Link>.
        </p>
      </div>
    </AppShell>
  );
};

export default AssistantPage;
