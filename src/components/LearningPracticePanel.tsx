import React, { useState } from "react";
import type { LearningProfile } from "../learning/learningProfile";
import { summarizeLearningProfile } from "../learning/learningProfile";
import type { PracticeExercise } from "../learning/practiceGenerator";
import { checkExerciseAnswer } from "../learning/practiceGenerator";
import type { IntelligenceMode, ModelProviderStatus } from "../agents/core/modelProvider";

interface LearningPracticePanelProps {
  profile: LearningProfile;
  exercise: PracticeExercise | null;
  intelligenceMode?: IntelligenceMode;
  providerStatus?: ModelProviderStatus;
  isAgentBusy?: boolean;
  syncStatusLabel?: string;
  onToggleIntelligenceMode?: (mode: IntelligenceMode) => void;
  onCancelAgent?: () => void;
  onToggleEnabled: (enabled: boolean) => void;
  onRequestReset: () => void;
  onStartPractice: () => void;
  onCompleteExercise: (exercise: PracticeExercise) => void;
}

const LearningPracticePanel: React.FC<LearningPracticePanelProps> = ({
  profile,
  exercise,
  intelligenceMode = "offline",
  providerStatus,
  isAgentBusy = false,
  syncStatusLabel = "Local browser storage (Sign in for cloud sync)",
  onToggleIntelligenceMode,
  onCancelAgent,
  onToggleEnabled,
  onRequestReset,
  onStartPractice,
  onCompleteExercise,
}) => {
  const [hintLevel, setHintLevel] = useState(0);
  const [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState("");

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!exercise || !answer.trim()) return;
    const correct = checkExerciseAnswer(exercise, answer.trim());
    if (correct) {
      setFeedback(`Correct! ${exercise.explanation}`);
      onCompleteExercise(exercise);
      setAnswer("");
    } else {
      setFeedback("Not the best move yet. Try a hint or look for checks, captures, and threats.");
    }
  };

  const handleNext = () => {
    setHintLevel(0);
    setAnswer("");
    setFeedback("");
    onStartPractice();
  };

  return (
    <section className="card pgn-card" aria-labelledby="learning-heading">
      <div className="card-header">
        <h2 id="learning-heading" className="card-title">Learning &amp; Practice</h2>
        {providerStatus && (
          <span
            className="badge"
            title={
              intelligenceMode === "offline"
                ? "Running deterministic offline agents"
                : providerStatus.available
                  ? "Connected to optional server-proxied AI provider"
                  : "AI provider unavailable; falling back to deterministic agents"
            }
          >
            {intelligenceMode === "offline"
              ? "Offline AI"
              : providerStatus.available
                ? "Hybrid AI"
                : "Fallback"}
          </span>
        )}
      </div>
      <p className="pgn-status" role="status">{summarizeLearningProfile(profile)}</p>
      <p className="analysis-note" style={{ marginTop: 4 }}>
        Storage: <strong>{syncStatusLabel}</strong>
      </p>
      <div className="coach-settings" style={{ marginTop: 8 }}>
        <label>
          <input
            type="checkbox"
            checked={profile.enabled}
            onChange={(e) => onToggleEnabled(e.target.checked)}
          />
          Track learning progress
        </label>
        {onToggleIntelligenceMode && (
          <label>
            <input
              type="checkbox"
              checked={intelligenceMode === "hybrid"}
              onChange={(e) => onToggleIntelligenceMode(e.target.checked ? "hybrid" : "offline")}
            />
            Optional online AI phrasing (verified accounts &amp; facts only)
          </label>
        )}
      </div>
      <p className="analysis-note" style={{ marginTop: 4 }}>
        Developer diagnostics live in <a href="#/settings" style={{ color: "var(--ds-accent-text)" }}>Settings → System</a>.
      </p>
      {providerStatus && (
        <p className="analysis-note" role="status">
          AI Coach:{" "}
          <strong>
            {intelligenceMode === "offline"
              ? "Offline · Deterministic"
              : providerStatus.lastOutcome === "ok"
                ? `Online AI Verified · ${providerStatus.lastModelId || "Groq"}`
                : providerStatus.lastOutcome === "error"
                  ? "Fallback (last model call failed)"
                  : providerStatus.available
                    ? `Proxy Healthy · Ready (${providerStatus.label})`
                    : /kill switch|disabled/i.test(providerStatus.lastError || "")
                      ? "Online AI Disabled (Safe)"
                      : /sign in/i.test(providerStatus.lastError || "")
                        ? "Sign in for Online AI"
                        : "Offline Fallback"}
          </strong>
          {providerStatus.lastError && intelligenceMode === "hybrid" ? ` (${providerStatus.lastError})` : ""}
        </p>
      )}
      <div className="assistance-actions">
        <button type="button" className="ghost-btn" onClick={handleNext}>
          {exercise ? "Next Exercise" : "Start Practice"}
        </button>
        {isAgentBusy && onCancelAgent && (
          <button type="button" className="ghost-btn danger" onClick={onCancelAgent}>
            Cancel AI
          </button>
        )}
        <button type="button" className="ghost-btn danger" onClick={onRequestReset}>
          Reset History
        </button>
      </div>

      {exercise && (
        <div className="coach-feedback" style={{ marginTop: 8 }}>
          <strong>{exercise.title} ({exercise.sourceLabel})</strong>
          <p>{exercise.prompt}</p>
          <div className="assistance-actions">
            <button
              type="button"
              className="ghost-btn"
              disabled={hintLevel >= exercise.hints.length}
              onClick={() => setHintLevel((prev) => Math.min(exercise.hints.length, prev + 1))}
            >
              {hintLevel === 0 ? "Show Hint" : `Hint (${hintLevel}/${exercise.hints.length})`}
            </button>
          </div>
          {hintLevel > 0 && (
            <p className="analysis-note" role="status">
              Hint {hintLevel}: {exercise.hints[hintLevel - 1]}
            </p>
          )}
          <form className="coach-form" style={{ marginTop: 8 }} onSubmit={handleSubmit}>
            <input
              aria-label="Your practice move (SAN or UCI)"
              value={answer}
              maxLength={12}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="e.g. Qh4# or Nxd5"
            />
            <button type="submit" className="ghost-btn" disabled={!answer.trim()}>
              Check
            </button>
          </form>
          {feedback && (
            <p className="pgn-status" role="status" style={{ marginTop: 6 }}>
              {feedback}
            </p>
          )}
        </div>
      )}
    </section>
  );
};

export default LearningPracticePanel;
