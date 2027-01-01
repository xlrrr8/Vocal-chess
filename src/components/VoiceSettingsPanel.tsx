import React, { useEffect, useState } from "react";
import { usePreferences } from "../platform/preferences/PreferencesContext";
import type { NarrationAccent, NarrationVerbosity } from "../platform/preferences/preferencesStore";
import {
  listEnglishVoices,
  getNarrationPlaybackStatus,
  repeatLastAnnouncement,
  stopSpeaking,
  testVoiceSample,
} from "../voice/narrationService";
import type { VoiceOptionInfo } from "../voice/narrationService";
import { PIPER_CANDIDATE_VOICES, probePiperAvailability } from "../voice/piperAdapter";
import type { PiperProbeResult } from "../voice/piperAdapter";
import {
  KOKORO_ESTIMATED_MB,
  KOKORO_LICENSE,
  KOKORO_VOICE_CATALOG,
  checkKokoroDeviceSupport,
  getKokoroOptIn,
  getKokoroRuntimeStatus,
  loadKokoroOptIn,
  saveKokoroOptIn,

} from "../voice/kokoroAdapter";
import type { KokoroProgressEvent } from "../voice/kokoroAdapter";

const VoiceSettingsPanel: React.FC = () => {
  const { prefs, updateNarration } = usePreferences();
  const { narration } = prefs;
  const [voices, setVoices] = useState<VoiceOptionInfo[]>([]);
  const [feedback, setFeedback] = useState("");
  const [piperEnabled, setPiperEnabled] = useState(false);
  const [piperStatus, setPiperStatus] = useState<PiperProbeResult | null>(null);
  const [kokoroOptIn, setKokoroOptIn] = useState(() => getKokoroOptIn());
  const [kokoroDevice] = useState(() => checkKokoroDeviceSupport());
  const [kokoroState, setKokoroState] = useState(() => getKokoroRuntimeStatus().status);
  const [kokoroProgress, setKokoroProgress] = useState<KokoroProgressEvent | null>(null);
  const [kokoroMsg, setKokoroMsg] = useState("");
  const [playback, setPlayback] = useState(getNarrationPlaybackStatus);
  useEffect(() => {
    const refresh = () => setPlayback(getNarrationPlaybackStatus());
    window.addEventListener("vocal-chess-narration-status", refresh);
    return () => window.removeEventListener("vocal-chess-narration-status", refresh);
  }, []);

  useEffect(() => {
    const refresh = () => setVoices(listEnglishVoices());
    refresh();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.addEventListener?.("voiceschanged", refresh);
      return () => window.speechSynthesis.removeEventListener?.("voiceschanged", refresh);
    }
  }, []);

  const playSample = (label: string, sample: string) => {
    const ok = testVoiceSample(sample, narration);
    setFeedback(
      ok
        ? `Playing sample: ${label}`
        : "Speech synthesis is unavailable in this browser."
    );
  };

  return (
    <div className="vc-customizer-grid">
      <div className="ds-card" style={{ gridColumn: "1 / -1" }}>
        <h3 className="ds-card-title">Natural neural voice · Kokoro</h3>
        <p className="ds-card-subtitle">
          Optional local English voice ({KOKORO_LICENSE}). Download approximately {KOKORO_ESTIMATED_MB} MB of model weights plus runtime and voice files. This applies to gameplay on this device. Speech is generated locally; if loading or playback fails, browser narration is used.
        </p>
        <p className="ds-toast ds-toast-info" role="status" style={{ marginBottom: 10 }}>
          <strong>Device Check ({kokoroDevice.backend.toUpperCase()}):</strong> {kokoroDevice.reason}
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <label className="ds-label" style={{ minWidth: 220, margin: 0 }}>
            <span>Kokoro neural voice</span>
            <select
              className="ds-select"
              value={kokoroOptIn.voiceId}
              disabled={kokoroState === "loading"}
              onChange={(e) => {
                const nextVoice = e.target.value;
                setKokoroOptIn((prev) => ({ ...prev, voiceId: nextVoice }));
                saveKokoroOptIn(kokoroOptIn.enabled, nextVoice);
              }}
            >
              {KOKORO_VOICE_CATALOG.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} ({v.accent})
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="ds-btn ds-btn-primary ds-btn-sm"
            disabled={!kokoroDevice.supported || kokoroState === "loading" || (kokoroState === "ready" && kokoroOptIn.enabled)}
            onClick={() => {
              setKokoroMsg("");
              setKokoroState("loading");
              void loadKokoroOptIn((ev) => setKokoroProgress(ev)).then((res) => {
                if (res.ok) {
                  setKokoroState("ready");
                  setKokoroOptIn((prev) => ({ ...prev, enabled: true }));
                  saveKokoroOptIn(true, getKokoroOptIn().voiceId);
                  setKokoroMsg(`Neural voice ready on ${res.backend}. Test it here; gameplay uses this voice too.`);
                } else {
                  setKokoroState("error");
                  setKokoroMsg(res.error || "Unable to load Kokoro-82M; using browser fallback.");
                }
              });
            }}
          >
            {kokoroState === "ready"
              ? (kokoroOptIn.enabled ? "Neural voice active" : "Enable neural voice")
              : kokoroState === "loading"
                ? "Downloading..."
                : kokoroOptIn.enabled ? "Load neural voice (cached if available)" : `Enable & Download (~${KOKORO_ESTIMATED_MB} MB)`}
          </button>
          <button
            type="button"
            className="ds-btn ds-btn-secondary ds-btn-sm"
            disabled={kokoroState !== "ready" || !kokoroOptIn.enabled}
            onClick={() => playSample("Neural voice", "Welcome to Vocal Chess. Your knight moves to F three.")}
          >
            Test Neural Voice
          </button>
          <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm"
            disabled={!kokoroOptIn.enabled || kokoroState === "loading"}
            onClick={() => {
              stopSpeaking();
              saveKokoroOptIn(false, kokoroOptIn.voiceId);
              setKokoroOptIn(prev => ({ ...prev, enabled: false }));
              setKokoroMsg("Browser voice selected.");
            }}>Use browser voice</button>
        </div>
        {kokoroProgress && kokoroState === "loading" && (
          <p className="ds-card-subtitle" style={{ marginTop: 8 }}>
            {kokoroProgress.status}{typeof kokoroProgress.progress === "number" ? ` (${kokoroProgress.progress}%)` : ""}
          </p>
        )}
        {kokoroMsg && (
          <p className={`ds-toast ${kokoroState === "ready" ? "ds-toast-success" : "ds-toast-warning"}`} role="status" style={{ marginTop: 10 }}>
            {kokoroMsg}
          </p>
        )}
      </div>
      <div className="ds-card">
        <h3 className="ds-card-title">Voice Engine &amp; Accent</h3>
        <p className="ds-card-subtitle">
          Choose a browser voice or load the optional neural voice below. The same narration engine is used during games and previews.
        </p>

        <label className="ds-toggle-row" style={{ marginBottom: 12 }}>
          <span>Enable spoken narration</span>
          <input
            type="checkbox"
            checked={narration.enabled}
            onChange={(e) => { updateNarration({ enabled: e.target.checked }); if (!e.target.checked) stopSpeaking(); }}
          />
        </label>

        <div className="auth-form">
          <label className="ds-label">
            <span>Preferred English accent</span>
            <select
              className="ds-select"
              value={narration.accent}
              onChange={(e) => updateNarration({ accent: e.target.value as NarrationAccent, voiceURI: "" })}
            >
              <option value="en-IN">Indian English (en-IN)</option>
              <option value="en-US">American English (en-US)</option>
              <option value="en-GB">British English (en-GB)</option>
              <option value="auto">Automatic (best available)</option>
            </select>
          </label>

          <label className="ds-label">
            <span>Specific voice ({voices.length} English voices detected)</span>
            <select
              className="ds-select"
              value={narration.voiceURI}
              onChange={(e) => updateNarration({ voiceURI: e.target.value })}
            >
              <option value="">Auto-select best natural voice</option>
              {voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang}){v.naturalHint ? " — Recommended" : ""}
                </option>
              ))}
            </select>
          </label>

          <label className="ds-label">
            <span>Narration style</span>
            <select
              className="ds-select"
              value={narration.verbosity}
              onChange={(e) => updateNarration({ verbosity: e.target.value as NarrationVerbosity })}
            >
              <option value="brief">Brief (Knight to F three.)</option>
              <option value="conversational">Conversational (You&apos;ve moved your knight to F three.)</option>
              <option value="detailed">Detailed (You&apos;ve moved your knight from G one to F three.)</option>
            </select>
          </label>
        </div>
      </div>

      <div className="ds-card">
        <h3 className="ds-card-title">Speech Tuning &amp; Preview</h3>
        <div className="auth-form">
          <label className="ds-label">
            <span>Speaking speed: {narration.rate.toFixed(2)}×</span>
            <input
              type="range"
              className="ds-range"
              min={0.7}
              max={1.4}
              step={0.02}
              value={narration.rate}
              onChange={(e) => updateNarration({ rate: Number(e.target.value) })}
            />
          </label>

          <label className="ds-label">
            <span>Browser voice pitch: {narration.pitch.toFixed(2)}</span>
            <input
              type="range"
              className="ds-range"
              min={0.8}
              max={1.2}
              step={0.02}
              value={narration.pitch}
              onChange={(e) => updateNarration({ pitch: Number(e.target.value) })}
            />
          </label>

          <label className="ds-label">
            <span>Volume: {Math.round(narration.volume * 100)}%</span>
            <input
              type="range"
              className="ds-range"
              min={0}
              max={1}
              step={0.05}
              value={narration.volume}
              onChange={(e) => updateNarration({ volume: Number(e.target.value) })}
            />
          </label>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 16 }}>
          <button
            type="button"
            className="ds-btn ds-btn-primary ds-btn-sm"
            onClick={() => playSample("Test Voice", "Welcome to Vocal Chess. You've moved your knight to F three.")}
          >
            Test Voice
          </button>
          <button
            type="button"
            className="ds-btn ds-btn-secondary ds-btn-sm"
            onClick={() => playSample("Capture & Check", "The queen captures on E five. Your king is in check.")}
          >
            Preview Capture &amp; Check
          </button>
          <button
            type="button"
            className="ds-btn ds-btn-secondary ds-btn-sm"
            onClick={() => {
              const ok = repeatLastAnnouncement();
              setFeedback(ok ? "Repeating last announcement." : "Nothing spoken yet.");
            }}
          >
            Repeat Last
          </button>
          <button
            type="button"
            className="ds-btn ds-btn-danger ds-btn-sm"
            onClick={() => {
              stopSpeaking();
              setFeedback("Speech stopped.");
            }}
          >
            Stop Speaking
          </button>
        </div>

        <p className="ds-card-subtitle" role="status">{
          playback === "generating" ? "Generating neural speech…" : playback === "neural" ? "Playing neural voice" :
          playback === "fallback" ? "Playing browser fallback" : playback === "browser" ? "Playing browser voice" :
          playback === "unavailable" ? "No audio output available" : kokoroOptIn.enabled && kokoroState === "ready" ? "Neural voice selected" : kokoroOptIn.enabled ? "Browser fallback until neural voice is loaded" : "Browser voice selected"
        }</p>
        {feedback && (
          <p className="ds-toast ds-toast-info" role="status" style={{ marginTop: 12 }}>
            {feedback}
          </p>
        )}
      </div>

      <div className="ds-card" style={{ gridColumn: "1 / -1" }}>
        <h3 className="ds-card-title">Announcement Preferences</h3>
        <div className="vc-settings-two-col">
          <label className="ds-toggle-row">
            <span>Move announcements</span>
            <input
              type="checkbox"
              checked={narration.announcements.moves}
              onChange={(e) =>
                updateNarration({ announcements: { ...narration.announcements, moves: e.target.checked } })
              }
            />
          </label>
          <label className="ds-toggle-row">
            <span>Captures</span>
            <input
              type="checkbox"
              checked={narration.announcements.captures}
              onChange={(e) =>
                updateNarration({ announcements: { ...narration.announcements, captures: e.target.checked } })
              }
            />
          </label>
          <label className="ds-toggle-row">
            <span>Checks &amp; threats</span>
            <input
              type="checkbox"
              checked={narration.announcements.checks}
              onChange={(e) =>
                updateNarration({ announcements: { ...narration.announcements, checks: e.target.checked } })
              }
            />
          </label>
          <label className="ds-toggle-row">
            <span>Checkmate &amp; game results</span>
            <input
              type="checkbox"
              checked={narration.announcements.gameResults}
              onChange={(e) =>
                updateNarration({ announcements: { ...narration.announcements, gameResults: e.target.checked } })
              }
            />
          </label>
          <label className="ds-toggle-row">
            <span>Coaching hints</span>
            <input
              type="checkbox"
              checked={narration.announcements.hints}
              onChange={(e) =>
                updateNarration({ announcements: { ...narration.announcements, hints: e.target.checked } })
              }
            />
          </label>
          <label className="ds-toggle-row">
            <span>Navigation prompts</span>
            <input
              type="checkbox"
              checked={narration.announcements.navigation}
              onChange={(e) =>
                updateNarration({ announcements: { ...narration.announcements, navigation: e.target.checked } })
              }
            />
          </label>
        </div>
      </div>

      <details className="ds-card" style={{ gridColumn: "1 / -1" }}>
        <summary>Advanced: self-hosted Piper availability probe</summary>
        <p className="ds-card-subtitle">
          Optional self-hosted neural voice adapter (MIT runtime). No ~63 MB voice model is bundled or auto-downloaded. When unavailable, enhanced Browser SpeechSynthesis stays active seamlessly.
        </p>
        <label className="ds-toggle-row">
          <span>Enable experimental Piper endpoint probe</span>
          <input
            type="checkbox"
            checked={piperEnabled}
            onChange={(e) => {
              const next = e.target.checked;
              setPiperEnabled(next);
              if (next) {
                setPiperStatus({ status: "checking", endpointConfigured: false, reason: "Checking Piper endpoint..." });
                void probePiperAvailability().then(setPiperStatus);
              } else {
                setPiperStatus(null);
              }
            }}
          />
        </label>
        {piperStatus && (
          <p className={`ds-toast ${piperStatus.status === "available" ? "ds-toast-success" : "ds-toast-info"}`} role="status" style={{ marginTop: 10 }}>
            <strong>{piperStatus.status === "available" ? "Piper Ready:" : "Browser Fallback Active:"}</strong> {piperStatus.reason}
          </p>
        )}
        <p className="ds-card-subtitle" style={{ marginTop: 10, marginBottom: 0 }}>
          Candidate models evaluated: {PIPER_CANDIDATE_VOICES.map((v) => `${v.id} (~${v.approxDownloadMb} MB, ~${v.approxRamMb} MB RAM)`).join(" · ")}. See <code>docs/PIPER_TTS_EVALUATION.md</code>.
        </p>
      </details>


    </div>
  );
};

export default VoiceSettingsPanel;
