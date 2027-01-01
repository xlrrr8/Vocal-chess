import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AppShell from "../components/AppShell";
import ConfirmDialog from "../components/ConfirmDialog";
import { useAuth } from "../platform/auth/AuthContext";
import { loadAccountData, saveAccountData } from "../platform/sync/migrationService";
import { clearAccountMemory, loadAccountMemory } from "../platform/memory/accountMemory";
import type { MemoryEntry } from "../platform/memory/accountMemory";
import { fetchCloudMemory } from "../platform/sync/supabaseCloudSync";
import { clearSyncQueueForUser } from "../platform/sync/syncEngine";
import { createEmptyLearningProfile, loadLearningProfile, saveLearningProfile } from "../learning/learningProfile";
import { loadSavedGame } from "../gamePersistence";
import { GAME_MODES } from "../gameModes";
import {
  CHESS_AVATARS,
  computeAchievements,
  getAvatarSpec,
  loadProfileExtras,
  saveProfileExtras,
} from "../platform/profile/userProfileExtras";
import type { AvatarId } from "../platform/profile/userProfileExtras";

const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, session, authBackend, supabaseClient, hasGuestDataToMigrate, migrateGuestData, updateDisplayName, logout, hasMinRole, syncNotice } = useAuth();
  const [nameInput, setNameInput] = useState(user.displayName);
  const [statusMsg, setStatusMsg] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);
  const [cloudMemory, setCloudMemory] = useState<MemoryEntry[]>([]);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [profileExtras, setProfileExtras] = useState(() => loadProfileExtras(user.id));

  useEffect(() => {
    setProfileExtras(loadProfileExtras(user.id));
  }, [user.id]);

  useEffect(() => {
    setNameInput(user.displayName);
  }, [user.displayName]);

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
  const achievements = useMemo(
    () => computeAchievements(profile, memoryEntries.length),
    [profile, memoryEntries.length]
  );
  const activeAvatar = getAvatarSpec(profileExtras.avatarId);

  const topOpenings = Object.entries(profile.openingHabits).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const topWeaknesses = Object.entries(profile.recurringWeaknesses).sort((a, b) => b[1] - a[1]).slice(0, 4);

  const errorBars = [
    { label: "Blunders", value: profile.commonMistakes.blunder, color: "#f87171" },
    { label: "Mistakes", value: profile.commonMistakes.mistake, color: "#fbbf24" },
    { label: "Inaccuracies", value: profile.commonMistakes.inaccuracy, color: "#38bdf8" },
  ];
  const totalErrors = errorBars.reduce((sum, b) => sum + b.value, 0);
  const maxErr = Math.max(1, ...errorBars.map((b) => b.value));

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
      to: "/history",
    },
    {
      label: "Ask the AI Chess Assistant a coaching question",
      done: memoryEntries.length > 0,
      cta: "Open AI Assistant",
      to: "/assistant",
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

  const handleExportData = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      account: {
        id: user.id,
        displayName: user.displayName,
        role: user.role,
        backend: authBackend,
      },
      learningProfile: profile,
      savedGame: savedGame
        ? {
            mode: savedGame.mode,
            moveCount: savedGame.moveCount,
            settings: savedGame.settings,
            pgn: savedGame.pgn,
            updatedAt: savedGame.updatedAt,
          }
        : null,
      aiMemory: memoryEntries,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vocal-chess-data-${user.id.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg("Exported your local/account learning data as JSON (no credentials included).");
  };

  const handleConfirmClear = () => {
    const empty = createEmptyLearningProfile();
    if (accountBundle) {
      saveAccountData({ ...accountBundle, learningProfile: empty, migratedAt: new Date().toISOString() });
    } else {
      saveLearningProfile(empty);
    }
    clearAccountMemory(user.id);
    clearSyncQueueForUser(user.id);
    setCloudMemory([]);
    setConfirmClearOpen(false);
    setRefreshTick((t) => t + 1);
    setStatusMsg("Cleared local account learning history, AI memory, and queued sync items.");
  };

  const handleLogout = async () => {
    await logout();
    navigate("/");
  };

  return (
    <AppShell
      title={`Welcome, ${user.displayName}`}
      subtitle={`Role: ${user.role} · Backend: ${authBackend === "supabase" ? "Supabase Cloud (RLS)" : "Local Account Storage"}${!user.emailVerified ? " · Email not verified" : ""}`}
    >
      <div className="dashboard-toolbar">
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link to="/assistant" className="ghost-btn">AI Assistant</Link>
          <Link to="/history" className="ghost-btn">History &amp; Analytics</Link>
          {hasMinRole("admin") && <Link to="/admin" className="ghost-btn">Admin Console</Link>}
        </div>
        <button type="button" className="ghost-btn danger" onClick={() => void handleLogout()}>
          Sign Out
        </button>
      </div>

      {hasGuestDataToMigrate && (
        <div className="saved-game-banner" role="status" style={{ marginBottom: 20 }}>
          <span>Browser-local guest games or learning progress found. Migrate safely into your account?</span>
          <button type="button" className="primary-btn" style={{ padding: "8px 18px", fontSize: "0.85rem" }} onClick={handleMigrate}>
            Migrate Guest Data
          </button>
        </div>
      )}

      {(statusMsg || syncNotice) && (
        <p className="pgn-status" role="status" style={{ marginBottom: 16 }}>
          {statusMsg || syncNotice}
        </p>
      )}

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
          <div className="card-header">
            <h2 className="card-title">Recorded Statistics</h2>
            <Link to="/history" className="ghost-btn" style={{ padding: "5px 10px", fontSize: "0.75rem" }}>Full Analytics</Link>
          </div>
          <div className="stats-grid" style={{ marginTop: 10 }}>
            <div className="stat-item"><span>{profile.gamesPlayed}</span><label>Games Analyzed</label></div>
            <div className="stat-item"><span>{profile.completedExercises.length}</span><label>Exercises Solved</label></div>
            <div className="stat-item blunder"><span>{profile.commonMistakes.blunder}</span><label>Blunders</label></div>
            <div className="stat-item mistake"><span>{profile.commonMistakes.mistake}</span><label>Mistakes</label></div>
          </div>
          <p className="analysis-note">Real recorded counts only — zero fabricated metrics.</p>
        </section>

        <section className="card pgn-card">
          <h2 className="card-title">Progress Overview</h2>
          {totalErrors > 0 ? (
            <svg viewBox="0 0 360 130" className="vc-chart-svg" role="img" aria-label="Recorded blunder, mistake, and inaccuracy counts">
              {errorBars.map((bar, idx) => {
                const y = 12 + idx * 38;
                const width = Math.max(6, (bar.value / maxErr) * 200);
                return (
                  <g key={bar.label}>
                    <text x="0" y={y + 16} fill="var(--ds-text-secondary)" fontSize="13">{bar.label}</text>
                    <rect x="108" y={y + 2} width="200" height="20" rx="6" fill="var(--ds-border)" />
                    <rect x="108" y={y + 2} width={width} height="20" rx="6" fill={bar.color} />
                    <text x="318" y={y + 16} fill="var(--ds-text)" fontSize="13" fontWeight="700">{bar.value}</text>
                  </g>
                );
              })}
            </svg>
          ) : (
            <p className="assistance-description">
              No analyzed games yet. Finish a game and run <strong>Analyze Game (CPL)</strong> to generate real Stockfish progress charts.
            </p>
          )}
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

        <section className="card pgn-card" style={{ gridColumn: "1 / -1" }}>
          <div className="card-header">
            <h2 className="card-title">Achievements ({achievements.filter((a) => a.unlocked).length} / {achievements.length})</h2>
            <span className="ds-badge">Earned from real activity only</span>
          </div>
          <div className="v4-achievements-grid" style={{ marginTop: 10 }}>
            {achievements.map((ach) => (
              <div key={ach.id} className={`v4-achievement-card ${ach.unlocked ? "v4-achievement-unlocked" : ""}`}>
                <span className="v4-ach-badge" aria-hidden="true">{ach.badge}</span>
                <div className="v4-ach-meta">
                  <strong>{ach.title}</strong>
                  <span>{ach.description}</span>
                  <small>{ach.unlocked ? "Unlocked" : ach.progressText}</small>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="card pgn-card">
          <h2 className="card-title">Profile &amp; Avatar</h2>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
            <span
              className="vc-avatar"
              aria-hidden="true"
              style={{
                width: 48,
                height: 48,
                fontSize: "1.5rem",
                background: activeAvatar.bg,
                color: activeAvatar.accent,
                border: `1.5px solid ${activeAvatar.accent}77`,
              }}
            >
              {activeAvatar.glyph}
            </span>
            <div>
              <strong>{user.displayName}</strong>
              <p className="analysis-note" style={{ margin: 0 }}>{activeAvatar.label}</p>
            </div>
          </div>
          <div className="v4-avatar-picker" role="radiogroup" aria-label="Choose chess avatar" style={{ marginBottom: 12 }}>
            {CHESS_AVATARS.map((av) => (
              <button
                key={av.id}
                type="button"
                role="radio"
                aria-checked={profileExtras.avatarId === av.id}
                aria-label={av.label}
                title={av.label}
                className={`v4-avatar-btn ${profileExtras.avatarId === av.id ? "v4-avatar-active" : ""}`}
                style={{ background: av.bg, color: av.accent }}
                onClick={() => setProfileExtras(saveProfileExtras(user.id, { ...profileExtras, avatarId: av.id as AvatarId }))}
              >
                {av.glyph}
              </button>
            ))}
          </div>
          <form className="auth-form" onSubmit={handleSaveName}>
            <label className="auth-field">
              <span>Display name</span>
              <input type="text" maxLength={80} value={nameInput} onChange={(e) => setNameInput(e.target.value)} />
            </label>
            <label className="auth-field">
              <span>Study goal</span>
              <input
                type="text"
                maxLength={160}
                value={profileExtras.studyGoal}
                onChange={(e) => setProfileExtras(saveProfileExtras(user.id, { ...profileExtras, studyGoal: e.target.value }))}
              />
            </label>
            <button type="submit" className="ghost-btn">Save Profile</button>
          </form>
        </section>

        <section className="card pgn-card">
          <h2 className="card-title">Privacy &amp; Data Controls</h2>
          <p className="assistance-description">
            Export a JSON snapshot of your learning history and saved game, or wipe local learning history and AI memory for this account.
          </p>
          <div className="assistance-actions">
            <button type="button" className="ghost-btn" onClick={handleExportData}>Export My Data (JSON)</button>
            <button type="button" className="ghost-btn danger" onClick={() => setConfirmClearOpen(true)}>Clear Learning Data</button>
          </div>
        </section>

        <section className="card pgn-card" style={{ gridColumn: "1 / -1" }}>
          <h2 className="card-title">Install Vocal Chess (PWA)</h2>
          <p className="assistance-description">
            Install as a standalone app with offline Stockfish 19 WASM gameplay. Auth tokens and API calls are never cached by the service worker.
          </p>
          <div className="vc-install-grid">
            <div>
              <strong>Desktop (Chrome / Edge)</strong>
              <p className="analysis-note">Click <strong>Install App</strong> in the sidebar (or the address-bar install icon).</p>
            </div>
            <div>
              <strong>Android (Chrome)</strong>
              <p className="analysis-note">Open the browser menu (⋮) and choose <strong>Add to Home screen / Install app</strong>.</p>
            </div>
            <div>
              <strong>iPhone / iPad (Safari)</strong>
              <p className="analysis-note">Tap the <strong>Share</strong> icon and select <strong>Add to Home Screen</strong>.</p>
            </div>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear Learning Data?"
        description="This removes local account learning statistics, saved mistake examples, AI memory, and queued sync items. Your account login itself is not deleted."
        confirmLabel="Clear Data"
        cancelLabel="Cancel"
        onConfirm={handleConfirmClear}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </AppShell>
  );
};

export default DashboardPage;
