import React, { useCallback, useEffect, useRef, useState } from "react";
import { HashRouter as Router, Routes, Route, Navigate, useParams, useLocation, useNavigate } from "react-router-dom";
import HomePage from "./HomePage";
import ModeSelection from "./ModeSelection";
import Game from "./Game";
import AuthPage from "./pages/AuthPage";
import DashboardPage from "./pages/DashboardPage";
import AdminPage from "./pages/AdminPage";
import AssistantPage from "./pages/AssistantPage";
import HistoryPage from "./pages/HistoryPage";
import SettingsPage from "./pages/SettingsPage";
import PrototypesPage from "./prototypes/PrototypesPage";
import ProtectedRoute from "./components/ProtectedRoute";
import { AuthProvider, useAuth } from "./platform/auth/AuthContext";
import { PreferencesProvider } from "./platform/preferences/PreferencesContext";
import { GAME_MODES, isGameMode } from "./gameModes";
import VoiceController from "./VoiceController";
import { PROVIDER_LABELS, repeatLastAnnouncement, speak, stopSpeaking } from "./speech";
import type { SpeechAlternative, VoiceProvider, VoiceStatus } from "./speech";
import { MENU_HELP, parseMenuCommand } from "./handsFreeCommands";

export type TranscriptHandler = (transcript: string, alternatives?: SpeechAlternative[]) => void;
type RegisterHandler = (handler: TranscriptHandler | null) => void;

const GameRoute: React.FC<{ register: RegisterHandler }> = ({ register }) => {
  const { mode } = useParams<{ mode: string }>();
  const { user } = useAuth();
  if (!isGameMode(mode)) return <Navigate to="/modes" replace />;
  return <Game key={user.id + ":" + mode} mode={mode} registerVoiceHandler={register} />;
};

const VoiceRouter: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("idle");
  const [activeProvider, setActiveProvider] = useState<VoiceProvider>("none");
  const gameHandler = useRef<TranscriptHandler | null>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement>(null);
  // The voice ribbon wraps on smaller screens. Measure the actual height so
  // sticky navigation and board sizing never overlap it at increased zoom.
  useEffect(() => {
    const bar = barRef.current;
    const shell = shellRef.current;
    if (!bar || !shell) return;
    const measure = () => shell.style.setProperty("--vc-acoustic-height", Math.ceil(bar.getBoundingClientRect().height) + "px");
    measure();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(bar);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [location.pathname.startsWith("/prototypes")]);
  const register = useCallback<RegisterHandler>((handler) => {
    gameHandler.current = handler;
  }, []);
  const gamePage = /^\/game\/(?:visually-impaired|physically-disabled|beginner|normal)$/.test(location.pathname);
  const prototypePage = location.pathname.startsWith("/prototypes");

  if (prototypePage) {
    return (
      <Routes>
        <Route path="/prototypes" element={<PrototypesPage />} />
        <Route path="/prototypes/:variant" element={<PrototypesPage />} />
      </Routes>
    );
  }

  const routeTranscript: TranscriptHandler = (transcript, alternatives = []) => {
    if (gamePage) {
      gameHandler.current?.(transcript, alternatives);
      return;
    }
    const command = parseMenuCommand(transcript);
    if (!command) return;
    if (command.kind === "help") {
      speak(MENU_HELP, { category: "navigation" });
      return;
    }
    if (command.kind === "modes") {
      navigate("/modes");
      speak("Choose visually impaired, physically disabled, beginner, or normal mode.", { category: "navigation" });
      return;
    }
    if (command.kind === "home") {
      navigate("/");
      speak("Vocal Chess home.", { category: "navigation" });
      return;
    }
    if (command.kind === "select") {
      navigate(`/game/${command.mode}`);
      speak(`${GAME_MODES[command.mode].title} mode. White to move. Say help for commands.`, { category: "navigation" });
    }
  };

  const providerSuffix = activeProvider !== "none" ? ` · ${PROVIDER_LABELS[activeProvider]}` : "";

  return (
    <div className="voice-session-shell" ref={shellRef}>
      <a
        href="#main-content"
        className="skip-link"
        onClick={(event) => {
          event.preventDefault();
          const main = document.getElementById("main-content");
          main?.focus();
          main?.scrollIntoView({ block: "start" });
        }}
      >
        Skip to main content
      </a>

      <aside ref={barRef} className="voice-session-bar" aria-label="Persistent acoustic voice control and microphone">
        <div className="voice-session-inner">
          <div className="voice-session-context">
            <strong>Voice control{providerSuffix}</strong>
            <span>{gamePage ? "Say your move or a command." : "Say start playing, choose a mode, or help."}</span>
          </div>

          <div className="v4-voice-bar-actions">
            <button
              type="button"
              className="ds-btn ds-btn-ghost ds-btn-sm vc-tts-quick"
              aria-label="Repeat last spoken announcement"
              title="Repeat last spoken announcement"
              onClick={() => repeatLastAnnouncement()}
            >
              Repeat
            </button>
            <button
              type="button"
              className="ds-btn ds-btn-ghost ds-btn-sm vc-tts-quick"
              aria-label="Stop speaking"
              title="Stop speaking"
              onClick={() => stopSpeaking()}
            >
              Stop speech
            </button>
          </div>

          {/* This controller stays mounted across every route. */}
          <VoiceController
            onTranscript={routeTranscript}
            status={voiceStatus}
            setStatus={setVoiceStatus}
            onProviderChange={setActiveProvider}
          />
        </div>
      </aside>

      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/modes" element={<ModeSelection />} />
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/assistant" element={<AssistantPage />} />
        <Route path="/history" element={<HistoryPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
        <Route path="/admin" element={<ProtectedRoute minRole="admin"><AdminPage /></ProtectedRoute>} />
        <Route path="/game" element={<Navigate to="/modes" replace />} />
        <Route path="/game/:mode" element={<GameRoute register={register} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
};

const ThemedShell: React.FC = () => {
  const { user } = useAuth();
  return (
    <PreferencesProvider key={user.id} userId={user.id}>
      <VoiceRouter />
    </PreferencesProvider>
  );
};

const App: React.FC = () => (
  <Router>
    <AuthProvider>
      <ThemedShell />
    </AuthProvider>
  </Router>
);

export default App;
