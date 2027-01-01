import React, { useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import AppShell from "../components/AppShell";
import { useAuth } from "../platform/auth/AuthContext";
import { workspaceStorage } from "../platform/sync/migrationService";
import { loadLearningProfile } from "../learning/learningProfile";
import { loadSavedGame } from "../gamePersistence";
import { GAME_MODES } from "../gameModes";

const HistoryPage: React.FC = () => {
  const { user, isAuthenticated } = useAuth();

  useEffect(() => {
    document.title = "History & Analytics | Vocal Chess";
  }, []);

  const storage = useMemo(() => workspaceStorage(isAuthenticated ? user.id : null), [isAuthenticated, user.id]);
  const profile = loadLearningProfile(storage);
  const saved = loadSavedGame(storage);

  const totalErrors =
    profile.commonMistakes.blunder +
    profile.commonMistakes.mistake +
    profile.commonMistakes.inaccuracy;

  const openings = Object.entries(profile.openingHabits).sort((a, b) => b[1] - a[1]);
  const maxOpening = Math.max(1, ...openings.map(([, v]) => v));

  const errorBars = [
    { label: "Blunders", value: profile.commonMistakes.blunder, color: "#f87171" },
    { label: "Mistakes", value: profile.commonMistakes.mistake, color: "#fbbf24" },
    { label: "Inaccuracies", value: profile.commonMistakes.inaccuracy, color: "#38bdf8" },
  ];
  const maxErr = Math.max(1, ...errorBars.map((e) => e.value));

  return (
    <AppShell
      title="Game History & Progress Analytics"
      subtitle="All charts and counts reflect real recorded games and analyzed moves — zero fabricated statistics."
    >
      <div className="dashboard-grid">
        <section className="card pgn-card">
          <h2 className="card-title">Error Breakdown (Real Data)</h2>
          {totalErrors > 0 ? (
            <svg viewBox="0 0 360 150" className="vc-chart-svg" role="img" aria-label="Bar chart of recorded blunders, mistakes, and inaccuracies">
              {errorBars.map((bar, idx) => {
                const y = 18 + idx * 44;
                const width = (bar.value / maxErr) * 200;
                return (
                  <g key={bar.label}>
                    <text x="0" y={y + 18} fill="var(--ds-text-secondary)" fontSize="13">{bar.label}</text>
                    <rect x="108" y={y + 2} width="200" height="22" rx="6" fill="var(--ds-surface-hover)" />
                    <rect x="108" y={y + 2} width={width} height="22" rx="6" fill={bar.color} />
                    <text x="318" y={y + 18} fill="var(--ds-text)" fontSize="13" fontWeight="700">{bar.value}</text>
                  </g>
                );
              })}
            </svg>
          ) : (
            <p className="assistance-description">
              No analyzed errors recorded yet. Finish a game and run <strong>Analyze Game (CPL)</strong> to populate real Stockfish analytics.
            </p>
          )}
        </section>

        <section className="card pgn-card">
          <h2 className="card-title">Opening Preferences</h2>
          {openings.length > 0 ? (
            <svg viewBox="0 0 360 150" className="vc-chart-svg" role="img" aria-label="Opening move frequency chart">
              {openings.slice(0, 4).map(([op, count], idx) => {
                const y = 14 + idx * 34;
                const width = Math.max(8, (count / maxOpening) * 220);
                return (
                  <g key={op}>
                    <text x="0" y={y + 15} fill="var(--ds-text-secondary)" fontSize="13" fontWeight="600">{op}</text>
                    <rect x="75" y={y} width="220" height="20" rx="6" fill="var(--ds-surface-hover)" />
                    <rect x="75" y={y} width={width} height="20" rx="6" fill="var(--ds-accent)" />
                    <text x="308" y={y + 15} fill="var(--ds-text)" fontSize="13">{count}x</text>
                  </g>
                );
              })}
            </svg>
          ) : (
            <p className="assistance-description">No opening habits recorded yet.</p>
          )}
        </section>

        <section className="card pgn-card" style={{ gridColumn: "1 / -1" }}>
          <h2 className="card-title">Saved Active Game</h2>
          {saved && saved.moveCount > 0 ? (
            <div className="saved-game-banner">
              <span>
                <strong>{GAME_MODES[saved.mode].title}</strong> mode · {saved.moveCount} moves · Side: {saved.settings.playerColor === "w" ? "White" : "Black"} · Difficulty: {saved.settings.difficulty}
              </span>
              <Link to={`/game/${saved.mode}`} className="primary-btn" style={{ textDecoration: "none", padding: "8px 18px", fontSize: "0.85rem" }}>
                Resume Game →
              </Link>
            </div>
          ) : (
            <p className="assistance-description">No unfinished game saved right now.</p>
          )}
        </section>

        <section className="card pgn-card" style={{ gridColumn: "1 / -1" }}>
          <h2 className="card-title">Saved Mistakes for Revision ({profile.savedMistakes.length})</h2>
          {profile.savedMistakes.length > 0 ? (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Played</th>
                    <th>Recommended</th>
                    <th>Class</th>
                    <th>CP Loss</th>
                  </tr>
                </thead>
                <tbody>
                  {profile.savedMistakes.map((m) => (
                    <tr key={m.id}>
                      <td><code>{m.playedSan}</code></td>
                      <td><code>{m.bestMoveSan}</code></td>
                      <td><span className={`cpl-tag cpl-${m.classification}`}>{m.classification}</span></td>
                      <td>{m.centipawnLoss}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="assistance-description">No mistake positions saved yet. Analyzed blunders and mistakes appear here automatically for practice revision.</p>
          )}
        </section>
      </div>
    </AppShell>
  );
};

export default HistoryPage;
