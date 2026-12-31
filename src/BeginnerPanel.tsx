import React, { useEffect, useRef, useState } from "react";
import type { Difficulty } from "./beginnerCoach";

export type CoachMessage = { question: string; answer: string };
interface Props {
  difficulty: Difficulty;
  onDifficulty: (value: Difficulty) => void;
  hints: boolean;
  onHints: (value: boolean) => void;
  legal: boolean;
  onLegal: (value: boolean) => void;
  feedback: string;
  messages: CoachMessage[];
  onAsk: (text: string) => void;
}
export default function BeginnerPanel({ difficulty, onDifficulty, hints, onHints, legal, onLegal, feedback, messages, onAsk }: Props) {
  const [input, setInput] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = end.current?.parentElement;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages]);
  return <section className="card beginner-coach" aria-labelledby="coach-heading">
    <div className="coach-heading">
      <span className="coach-icon" aria-hidden="true">♘</span>
      <div><h2 id="coach-heading" className="card-title">Chess coach</h2><p>Offline practice assistant</p></div>
    </div>
    <label className="coach-difficulty">Computer difficulty
      <select value={difficulty} onChange={e => onDifficulty(e.target.value as Difficulty)}>
        <option value="easy">Easy</option>
        <option value="medium">Medium</option>
        <option value="hard">Hard</option>
        <option value="expert">Expert</option>
      </select>
    </label>
    <div className="coach-settings">
      <label><input type="checkbox" checked={hints} onChange={e => onHints(e.target.checked)}/> Allow suggested moves</label>
      <label><input type="checkbox" checked={legal} onChange={e => onLegal(e.target.checked)}/> Highlight legal destinations</label>
    </div>
    <div className="coach-feedback" role="status"><strong>Move feedback</strong><p>{feedback || "Select a piece to see its legal moves. Try controlling the center first."}</p></div>
    <div className="coach-actions">
      <button className="ghost-btn" disabled={!hints} onClick={() => onAsk("Give me a hint")}>Get hint</button>
      <button className="ghost-btn" onClick={() => onAsk("Explain last move")}>Explain last move</button>
      <button className="ghost-btn" onClick={() => onAsk("Opening tips")}>Opening tips</button>
      <button className="ghost-btn" onClick={() => onAsk("How to castle")}>Castling</button>
      <button className="ghost-btn" onClick={() => onAsk("Hide hint")}>Clear hint</button>
    </div>
    <div className="coach-chat" role="log" aria-label="Coach conversation" aria-live="polite">
      {messages.length === 0 && <p>Ask about rules, tactics, your last move or the current position. You can also speak “give me a hint”.</p>}
      {messages.map((m, i) => <div className="coach-exchange" key={i}><p className="coach-question">{m.question}</p><p className="coach-answer">{m.answer}</p></div>)}
      <div ref={end}/>
    </div>
    <form className="coach-form" onSubmit={e => { e.preventDefault(); if (input.trim()) { onAsk(input.trim()); setInput(""); } }}>
      <input aria-label="Question for chess coach" value={input} maxLength={180} onChange={e => setInput(e.target.value)} placeholder="Ask the chess coach…" />
      <button type="submit" className="ghost-btn" disabled={!input.trim()}>Ask</button>
    </form>
  </section>;
}
