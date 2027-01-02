import React, { useEffect, useState } from "react";
import { usePreferences } from "../platform/preferences/PreferencesContext";
import type { NarrationAccent, NarrationVerbosity } from "../platform/preferences/preferencesStore";
import {
  listEnglishVoices,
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
  speakWithKokoro,
} from "../voice/kokoroAdapter";
import type { KokoroProgressEvent } from "../voice/kokoroAdapter";
import { VOICE_PERSONALITIES } from "../voice/voicePersonalities";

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
  const [selectedPersonality, setSelectedPersonality] = useState(VOICE_PERSONALITIES[0].id);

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
        <h3 className="ds-card-title">Original Voice Personalities</h3>
        <p className="ds-card-subtitle">
          One-click original narration styles (no celebrity cloning). Applies accent, pacing, pitch, verbosity, and preferred neural voice automatically — works free with Browser SpeechSynthesis or opted-in Kokoro-82M.
        </p>
        <div className="v4-gallery-grid" role="radiogroup" aria-label="Voice personalities">
          {VOICE_PERSONALITIES.map((p) => {
            const active = selectedPersonality === p.id;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`v4-gallery-card ${active ? "v4-gallery-selected" : ""}`}
                onClick={() => {
                  setSelectedPersonality(p.id);
                  updateNarration({
                    accent: p.accent,
                    rate: p.rate,
                    pitch: p.pitch,
                    verbosity: p.verbosity,
                    voiceURI: "",
                  });
                  setKokoroOptIn((prev) => ({ ...prev, voiceId: p.kokoroVoiceId }));
                  saveKokoroOptIn(kokoroOptIn.enabled, p.kokoroVoiceId);
                  setFeedback(`Selected ${p.name} (${p.genderHint}, ${p.accentLabel}).`);
                }}
              >
                <div className="v4-gallery-meta">
                  <strong>{p.name}</strong>
                  <span>{p.genderHint} · {p.rate.toFixed(2)}× · {p.verbosity}</span>
                  <span>{p.description}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="ds-card">
        <h3 className="ds-card-title">Voice Engine &amp; Accent</h3>
        <p className="ds-card-subtitle">
          Uses your browser&apos;s enhanced SpeechSynthesis voices (zero download, ₹0). Voice naturalness depends on the voices installed by your OS/browser — test samples below.
        </p>

        <label className="ds-toggle-row" style={{ marginBottom: 12 }}>
          <span>Enable spoken narration</span>
          <input
            type="checkbox"
            checked={narration.enabled}
            onChange={(e) => updateNarration({ enabled: e.target.checked })}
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
            <span>Pitch: {narration.pitch.toFixed(2)}</span>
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

      <div className="ds-card" style={{ gridColumn: "1 / -1" }}>
        <h3 className="ds-card-title">Experimental Neural TTS — Piper (Opt-In, Browser Fallback)</h3>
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
      </div>

      <div className="ds-card" style={{ gridColumn: "1 / -1" }}>
        <h3 className="ds-card-title">Optional Neural TTS — Kokoro-82M (Browser WebGPU / WASM)</h3>
        <p className="ds-card-subtitle">
          High-quality open-weight neural English speech (<strong>{KOKORO_LICENSE}</strong>).{" "}
          <strong>Disclosure:</strong> enabling downloads ~<strong>{KOKORO_ESTIMATED_MB} MB</strong> of quantized ONNX weights into your browser cache (one-time, ₹0, zero audio sent to servers). Browser SpeechSynthesis remains active as instant fallback.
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
            disabled={!kokoroDevice.supported || kokoroState === "loading"}
            onClick={() => {
              setKokoroMsg("");
              setKokoroState("loading");
              void loadKokoroOptIn((ev) => setKokoroProgress(ev)).then((res) => {
                if (res.ok) {
                  setKokoroState("ready");
                  setKokoroOptIn((prev) => ({ ...prev, enabled: true }));
                  saveKokoroOptIn(true, kokoroOptIn.voiceId);
                  setKokoroMsg(`Kokoro-82M ready on ${res.backend}. Click Test Neural Voice to audition.`);
                } else {
                  setKokoroState("error");
                  setKokoroMsg(res.error || "Unable to load Kokoro-82M; using browser fallback.");
                }
              });
            }}
          >
            {kokoroState === "ready"
              ? "Kokoro-82M Ready"
              : kokoroState === "loading"
                ? "Downloading..."
                : `Enable & Download (~${KOKORO_ESTIMATED_MB} MB)`}
          </button>
          <button
            type="button"
            className="ds-btn ds-btn-secondary ds-btn-sm"
            disabled={kokoroState !== "ready"}
            onClick={() => {
              setKokoroMsg("Synthesizing neural preview...");
              void speakWithKokoro(
                "Welcome to Vocal Chess. Your knight leaps gracefully to F three.",
                { voiceId: kokoroOptIn.voiceId, speed: narration.rate, volume: narration.volume }
              ).then((ok) => {
                setKokoroMsg(
                  ok
                    ? "Played Kokoro-82M neural English sample."
                    : "Neural playback failed — falling back to Browser SpeechSynthesis."
                );
                if (!ok) testVoiceSample("Welcome to Vocal Chess. Your knight leaps gracefully to F three.", narration);
              });
            }}
          >
            Test Neural Voice
          </button>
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
    </div>
  );
};

export default VoiceSettingsPanel;
