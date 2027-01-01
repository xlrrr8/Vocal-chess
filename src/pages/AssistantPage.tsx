import React, { useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Link } from "react-router-dom";
import AppShell from "../components/AppShell";
import { useAuth } from "../platform/auth/AuthContext";
import { createChessOrchestrator } from "../agents/chess/createChessOrchestrator";
import { loadLearningProfile } from "../learning/learningProfile";
import { loadSavedGame } from "../gamePersistence";
import { workspaceStorage } from "../platform/sync/migrationService";
import { loadAccountMemory, summarizeMemoryForAgent } from "../platform/memory/accountMemory";

interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  text: string;
  badge?: string;
}

const SUGGESTIONS = [
  "Opening tips",
  "How to castle",
  "Explain my mistakes like a beginner",
  "Based on my previous games, what should I practice today?",
  "What is a fork?",
  "Any threats?",
];

const AssistantPage: React.FC = () => {
  const { user, isAuthenticated } = useAuth();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const system = useRef<ReturnType<typeof createChessOrchestrator> | null>(null);
  if (!system.current) system.current = createChessOrchestrator(() => null);
  const logRef = useRef<HTMLDivElement>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Hello! I'm the Vocal Chess grounded AI assistant. Ask about chess rules, opening principles, tactics, your saved game position, or personalized practice recommendations.",
      badge: "Deterministic · Verified Facts",
    },
  ]);

  useEffect(() => {
    document.title = "AI Assistant | Vocal Chess";
  }, []);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [messages, busy]);

  const ask = async (raw: string) => {
    const text = raw.trim();
    if (!text || pending.current) return;
    pending.current = true;
    setMessages((prev) => [...prev, { id: `u_${Date.now()}`, role: "user", text }]);
    setInput("");
    setBusy(true);
    try {
      const storage = workspaceStorage(isAuthenticated ? user.id : null);
      const saved = loadSavedGame(storage);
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
        learningProfile: loadLearningProfile(storage),
      };
      const sys = system.current!;
      const res = await sys.orchestrator.handle({ input: text, state: snap, getCurrentState: () => snap });
      const mem = isAuthenticated ? summarizeMemoryForAgent(loadAccountMemory(user.id), 2) : [];
      const memNote = mem.length && /practice|mistake/i.test(text) ? ` (Account memory: ${mem[0]})` : "";
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          text: `${res.text}${memNote}`,
          badge: `${res.agentId} · Deterministic`,
        },
      ]);
    } catch {
      setMessages((prev) => [...prev, { id: `error_${Date.now()}`, role: "assistant", text: "I couldn't analyze that question. Please try again or open a game for a position-specific hint." }]);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return (
    <AppShell
      title="AI Chess Assistant"
      subtitle="Tool-grounded chess coaching, rules, tactics, and personalized study advice (uses your active saved game when available)."
    >
      <div className="assistant-workspace card pgn-card">
        <div className="assistant-suggestions" role="group" aria-label="Suggested prompts">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" className="ghost-btn" disabled={busy} onClick={() => void ask(s)}>
              {s}
            </button>
          ))}
        </div>

        <div ref={logRef} className="assistant-chat-log" role="log" aria-live="polite" aria-label="AI Assistant conversation">
          {messages.map((m) => (
            <div key={m.id} className={`assistant-bubble assistant-${m.role}`}>
              <p>{m.text}</p>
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
            placeholder="Ask about openings, tactics, king safety, or practice..."
            maxLength={240}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button type="submit" className="primary-btn" disabled={!input.trim() || busy} style={{ padding: "10px 22px", fontSize: "0.9rem" }}>
            Send
          </button>
        </form>

        <p className="analysis-note" style={{ marginTop: 10 }}>
          For voice-guided coaching, live Stockfish evaluations and move hints, open{" "}
          <Link to="/game/beginner" className="vc-inline-link">Beginner Mode</Link>.
        </p>
      </div>
    </AppShell>
  );
};

export default AssistantPage;
