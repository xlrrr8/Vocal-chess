import React, { useEffect, useState } from "react";
import AppShell from "../components/AppShell";
import BoardCustomizer from "../components/BoardCustomizer";
import VoiceSettingsPanel from "../components/VoiceSettingsPanel";
import { usePreferences } from "../platform/preferences/PreferencesContext";
import { useAuth } from "../platform/auth/AuthContext";
import type { UiTheme } from "../platform/preferences/preferencesStore";

type SettingsTab = "appearance" | "voice" | "system";

const SettingsPage: React.FC = () => {
  const { prefs, effectiveTheme, updateAppearance, resetPreferences } = usePreferences();
  const { isAuthenticated, authBackend } = useAuth();
  const [tab, setTab] = useState<SettingsTab>("appearance");
  const [devMode, setDevMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("vocal-chess.developer-mode") === "true";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.title = "Settings & Customization | Vocal Chess";
  }, []);

  const toggleDevMode = (enabled: boolean) => {
    setDevMode(enabled);
    try {
      window.localStorage.setItem("vocal-chess.developer-mode", String(enabled));
      window.dispatchEvent(new Event("vocal-chess-dev-mode"));
    } catch {
      // Ignore storage errors.
    }
  };

  return (
    <AppShell
      title="Settings & Customization"
      subtitle="Personalize Light/Dark theme, 2D & 3D board galleries, 7 sculpted piece sets, camera angles, and voice narration."
    >
      <div className="ds-tabs" role="tablist" aria-label="Settings sections" style={{ maxWidth: 520, marginBottom: 20 }}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "appearance"}
          className="ds-tab"
          onClick={() => setTab("appearance")}
        >
          Appearance &amp; Board
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "voice"}
          className="ds-tab"
          onClick={() => setTab("voice")}
        >
          Voice Narration
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "system"}
          className="ds-tab"
          onClick={() => setTab("system")}
        >
          System &amp; Licenses
        </button>
      </div>

      {tab === "appearance" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <section className="ds-card">
            <h3 className="ds-card-title">Interface Theme</h3>
            <p className="ds-card-subtitle">
              Active theme: <strong>{effectiveTheme === "light" ? "Ivory & Onyx" : "Grandmaster Atelier"}</strong>. Applies instantly across every page.
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }} role="radiogroup" aria-label="Interface theme">
              {([
                { id: "dark", label: "Dark Theme" },
                { id: "light", label: "Light Theme" },
                { id: "system", label: "Match System" },
              ] as Array<{ id: UiTheme; label: string }>).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={prefs.appearance.uiTheme === opt.id}
                  className={`ds-btn ${prefs.appearance.uiTheme === opt.id ? "ds-btn-primary" : "ds-btn-secondary"} ds-btn-sm`}
                  onClick={() => updateAppearance({ uiTheme: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <label className="ds-toggle-row atelier-background-toggle">
              <span>
                <strong>Chess studio background</strong>
                <small>Soft-focus artwork throughout the app. Hidden in fullscreen, high-contrast and visually impaired gameplay.</small>
              </span>
              <input
                type="checkbox"
                checked={prefs.appearance.ambientBackground !== false}
                onChange={(event) => updateAppearance({ ambientBackground: event.target.checked })}
              />
            </label>
          </section>

          <BoardCustomizer />
        </div>
      )}

      {tab === "voice" && <VoiceSettingsPanel />}

      {tab === "system" && (
        <div className="vc-customizer-grid">
          <section className="ds-card">
            <h3 className="ds-card-title">Developer &amp; Privacy</h3>
            <label className="ds-toggle-row">
              <span>Developer mode (show raw speech parser debug in games)</span>
              <input
                type="checkbox"
                checked={devMode}
                onChange={(e) => toggleDevMode(e.target.checked)}
              />
            </label>
            <p className="ds-card-subtitle" style={{ marginTop: 12, marginBottom: 0 }}>
              Preferences storage: <strong>{isAuthenticated && authBackend === "supabase" ? "Local + Account-Scoped" : "Local Browser Storage"}</strong>.
              All settings stay private to your browser/account.
            </p>
          </section>

          <section className="ds-card">
            <h3 className="ds-card-title">Asset Licenses &amp; Attribution</h3>
            <p className="ds-card-subtitle">
              All <strong>7 board themes</strong> and <strong>7 piece styles</strong> (2D SVG &amp; 3D procedural PBR geometries/textures) are <strong>100% original artwork</strong> created for Vocal Chess 4.0 — zero external copyrighted models or textures.
            </p>
            <p className="ds-card-subtitle" style={{ marginBottom: 14 }}>
              3D rendering: Three.js, React Three Fiber v8, Drei (MIT). Chess engine: Stockfish 19.0.2 Lite Single-Threaded WASM (GPL-3.0, unmodified — see <code>THIRD_PARTY_NOTICES.md</code>). Voice synthesis: Browser SpeechSynthesis default, optional Kokoro-82M (Apache-2.0, opt-in download) &amp; Piper adapter (MIT).
            </p>
            <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={resetPreferences}>
              Reset All Preferences to Default
            </button>
          </section>
        </div>
      )}
    </AppShell>
  );
};

export default SettingsPage;

