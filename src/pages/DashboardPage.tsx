import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../platform/auth/AuthContext";
import { loadAccountData } from "../platform/sync/migrationService";
import { loadAccountMemory } from "../platform/memory/accountMemory";
import type { MemoryEntry } from "../platform/memory/accountMemory";
import { fetchCloudMemory } from "../platform/sync/supabaseCloudSync";
import { loadLearningProfile } from "../learning/learningProfile";
import { loadSavedGame } from "../gamePersistence";
import { GAME_MODES } from "../gameModes";

const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, session, authBackend, supabaseClient, hasGuestDataToMigrate, migrateGuestData, updateDisplayName, logout, hasMinRole, syncNotice } = useAuth();
  const [nameInput, setNameInput] = useState(user.displayName);
  const [statusMsg, setStatusMsg] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);
  const [cloudMemory, setCloudMemory] = useState<MemoryEntry[]>([]);

  useEffect(() => {
    document.title = "Dashboard | Vocal Chess";
    if (authBackend === "supabase" && supabaseClient && session?.accessToken) {
      void fetchCloudMemory(supabaseClient, user.id, session.accessToken).then(setCloudMemory);
    }
  }, [authBackend, supabaseClient, session?.accessToken, user.id]);

  const accountBundle = useMemo(() => loadAccountData(user.id), [user.id, refreshTick]);
  const liveGuestProfile = useMemo(() => loadLearningProfile(), [refreshTick]);
  const profile = accountBundle?.learningProfile ?? liveGuestProfile;
  const savedGame = accountBundle?.savedGame ?? loadSavedGame();
  const memoryEntries = useMemo(
    () => (cloudMemory.length ? cloudMemory : loadAccountMemory(user.id)),
    [cloudMemory, user.id, refreshTick]
  );

  const topOpenings = Object.entries(profile.openingHabits).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const topWeaknesses = Object.entries(profile.recurringWeaknesses).sort((a, b) => b[1] - a[1]).slice(0, 4);

  const roadmapSteps = [
    {
      label: "Play & analyze your first game",
      done: profile.gamesPlayed > 0,
      cta: "Open Beginner Mode",
      to: "/game/beginner",
    },
    {
      label: "Complete a tactical practice exercise",
      done: profile.completedExercises.length > 0,
      cta: "Start Practice",
      to: "/game/beginner",
    },
    {
      label: "Review recorded blunders & mistakes",
      done: profile.savedMistakes.length === 0 && profile.gamesPlayed > 0,
      cta: profile.savedMistakes.length > 0 ? `${profile.savedMistakes.length} saved mistake(s) ready` : "Play to record games",
      to: "/game/beginner",
    },
  ];

  const handleSaveName = (event: React.FormEvent) => {
    event.preventDefault();
    const ok = updateDisplayName(nameInput);
    setStatusMsg(ok ? "Profile display name updated." : "Display name cannot be empty.");
  };

  const handleMigrate = () => {
    const res = migrateGuestData(false);
    if (res.migrated) {
      setStatusMsg(
        `Migrated guest data safely (${res.gamesMigrated} saved game, ${res.exercisesMerged} new exercise(s), ${res.mistakesMerged} new mistake(s)).`
      );
      setRefreshTick((t) => t + 1);
    } else {
      setStatusMsg(res.reason || "Nothing to migrate.");
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate("/");
  };

  return (
    <div className="mode-page">
      <main id="main-content" className="mode-shell dashboard-shell" tabIndex={-1} aria-labelledby="dashboard-title">
        <div className="mode-navigation" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link to="/" className="ghost-btn">Home</Link>
            <Link to="/modes" className="ghost-btn">Play Chess</Link>
            {hasMinRole("admin") && <Link to="/admin" className="ghost-btn">Admin Console</Link>}
          </div>
          <button type="button" className="ghost-btn danger" onClick={() => void handleLogout()}>
            Sign Out
          </button>
        </div>

        <header className="mode-intro">
          <h1 id="dashboard-title">Welcome, {user.displayName}</h1>
          <p>
            Role: <strong>{user.role}</strong> · Backend: <strong>{authBackend === "supabase" ? "Supabase Cloud (RLS)" : "Local Account Storage"}</strong>
            {!user.emailVerified && " · Email not verified"}
          </p>
        </header>

        {hasGuestDataToMigrate && (
          <div className="saved-game-banner" role="status" style={{ marginBottom: 20 }}>
            <span>Browser-local guest games or learning progress found. Migrate safely into your account?</span>
            <button type="button" className="primary-btn" style={{ padding: "8px 18px", fontSize: "0.85rem" }} onClick={handleMigrate}>
              Migrate Guest Data
            </button>
          </div>
        )}

        {(statusMsg || syncNotice) && <p className="pgn-status" role="status" style={{ marginBottom: 16 }}>{statusMsg || syncNotice}</p>}

        <div className="dashboard-grid">
          <section className="card pgn-card">
            <h2 className="card-title">Continue Playing</h2>
            {savedGame && savedGame.moveCount > 0 ? (
              <>
                <p className="assistance-description">
                  Unfinished game in <strong>{GAME_MODES[savedGame.mode].title}</strong> mode ({savedGame.moveCount} moves).
                </p>
                <Link to={`/game/${savedGame.mode}`} className="primary-btn" style={{ textDecoration: "none", display: "inline-flex" }}>
                  Resume Game →
                </Link>
              </>
            ) : (
              <>
                <p className="assistance-description">No unfinished game saved yet. Choose one of the 4 accessible modes to begin.</p>
                <Link to="/modes" className="primary-btn" style={{ textDecoration: "none", display: "inline-flex" }}>
                  Choose Mode →
                </Link>
              </>
            )}
          </section>

          <section className="card pgn-card">
            <h2 className="card-title">Recorded Statistics</h2>
            <div className="stats-grid" style={{ marginTop: 10 }}>
              <div className="stat-item"><span>{profile.gamesPlayed}</span><label>Games Analyzed</label></div>
              <div className="stat-item"><span>{profile.completedExercises.length}</span><label>Exercises Solved</label></div>
              <div className="stat-item blunder"><span>{profile.commonMistakes.blunder}</span><label>Blunders</label></div>
              <div className="stat-item mistake"><span>{profile.commonMistakes.mistake}</span><label>Mistakes</label></div>
            </div>
            <p className="analysis-note">Real recorded counts only — zero fabricated metrics.</p>
          </section>

          <section className="card pgn-card">
            <h2 className="card-title">Opening Habits &amp; Weaknesses</h2>
            <p className="analysis-note"><strong>Openings:</strong> {topOpenings.length ? topOpenings.map(([k, v]) => `${k} (${v}x)`).join(", ") : "None recorded yet."}</p>
            <p className="analysis-note"><strong>Recurring Weaknesses:</strong> {topWeaknesses.length ? topWeaknesses.map(([k, v]) => `${k} (${v}x)`).join(", ") : "None recorded yet."}</p>
            <p className="analysis-note"><strong>Saved Mistakes:</strong> {profile.savedMistakes.length}</p>
          </section>

          <section className="card pgn-card">
            <h2 className="card-title">Personalized Learning Roadmap</h2>
            <ul className="roadmap-list">
              {roadmapSteps.map((s) => (
                <li key={s.label}>
                  <span>{s.done ? "✓" : "○"} {s.label}</span>
                  <Link to={s.to} className="ghost-btn" style={{ padding: "5px 10px", fontSize: "0.75rem" }}>{s.cta}</Link>
                </li>
              ))}
            </ul>
          </section>

          <section className="card pgn-card">
            <h2 className="card-title">Account AI Memory</h2>
            {memoryEntries.length ? (
              <ul className="roadmap-list">
                {memoryEntries.slice(0, 4).map((m) => (
                  <li key={m.id}><span><strong>{m.topic}:</strong> {m.summary}</span></li>
                ))}
              </ul>
            ) : (
              <p className="assistance-description">No cross-session AI memory recorded yet. Play and analyze a game or solve practice drills to populate verified learning facts.</p>
            )}
          </section>

          <section className="card pgn-card">
            <h2 className="card-title">Profile Settings</h2>
            <form className="auth-form" onSubmit={handleSaveName}>
              <label className="auth-field">
                <span>Display name</span>
                <input type="text" maxLength={80} value={nameInput} onChange={(e) => setNameInput(e.target.value)} />
              </label>
              <button type="submit" className="ghost-btn">Save Profile</button>
            </form>
          </section>
        </div>
      </main>
    </div>
  );
};

export default DashboardPage;
