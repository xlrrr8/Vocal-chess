// Pure audio/VAD helpers used by VoiceController (unit-testable without a browser).

export interface VadConfig {
  /** Initial fallback ambient RMS floor before calibration completes. */
  initialNoiseFloor: number;
  /** Multiplier over ambient noise floor to enter speech state. */
  noiseMultiplier: number;
  /** Minimum RMS threshold so near-silence doesn't false-trigger. */
  minStartThreshold: number;
  /** Maximum RMS threshold so noisy rooms still allow loud speech. */
  maxStartThreshold: number;
  /** Ratio of startThreshold used to keep speech active (hysteresis). */
  continueRatio: number;
  /** Continuous energy required to confirm speech onset (filters clicks/taps). */
  minOnsetMs: number;
  /** Minimum confirmed speech duration to accept a recorded utterance. */
  minSpeechMs: number;
  /** Trailing silence required to end an utterance. */
  endSilenceMs: number;
  /** Hard cap for a single utterance. */
  maxUtteranceMs: number;
  /** Idle listening window before cycling the recorder buffer. */
  idleTimeoutMs: number;
}

export const DEFAULT_VAD_CONFIG: VadConfig = {
  initialNoiseFloor: 0.006,
  noiseMultiplier: 3.0,
  minStartThreshold: 0.012,
  maxStartThreshold: 0.065,
  continueRatio: 0.65,
  minOnsetMs: 90,
  minSpeechMs: 200,
  endSilenceMs: 950,
  maxUtteranceMs: 8000,
  idleTimeoutMs: 6000,
};

export interface VadStepResult {
  rms: number;
  noiseFloor: number;
  startThreshold: number;
  continueThreshold: number;
  speaking: boolean;
  hasSpeech: boolean;
  speechDurationMs: number;
  shouldStop: boolean;
  stopReason: "none" | "end_silence" | "max_length" | "idle_timeout";
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Compute normalized RMS [0..1] from unsigned 8-bit time-domain samples. */
export function computeRms(samples: ArrayLike<number>): number {
  const length = samples.length;
  if (!length) return 0;

  let sum = 0;
  for (let i = 0; i < length; i++) {
    const centered = (samples[i] - 128) / 128;
    sum += centered * centered;
  }

  return Math.sqrt(sum / length);
}

/**
 * Adaptive energy-based VAD with rolling noise floor, hysteresis, and onset
 * confirmation. Designed to handle steady built-in laptop fan/room noise and
 * brief keyboard/desk transients without blindly raising the threshold.
 */
export function createAdaptiveVad(
  startedAt: number,
  initialNoiseFloor?: number,
  overrides: Partial<VadConfig> = {}
) {
  const cfg: VadConfig = { ...DEFAULT_VAD_CONFIG, ...overrides };
  let noiseFloor = clamp(
    Number.isFinite(initialNoiseFloor) ? (initialNoiseFloor as number) : cfg.initialNoiseFloor,
    0.001,
    0.03
  );
  let previousAt = startedAt;
  let onsetDurationMs = 0;
  let speechStartedAt = 0;
  let lastSpeechAt = 0;
  let speechDurationMs = 0;
  let inSpeech = false;

  const thresholds = () => {
    const startThreshold = clamp(
      noiseFloor * cfg.noiseMultiplier,
      cfg.minStartThreshold,
      cfg.maxStartThreshold
    );
    const continueThreshold = clamp(
      startThreshold * cfg.continueRatio,
      cfg.minStartThreshold * cfg.continueRatio,
      startThreshold
    );
    return { startThreshold, continueThreshold };
  };

  return {
    getNoiseFloor: () => noiseFloor,
    step(rms: number, now: number): VadStepResult {
      const elapsed = clamp(now - previousAt, 0, 100);
      previousAt = now;

      const { startThreshold, continueThreshold } = thresholds();
      const activeThreshold = inSpeech ? continueThreshold : startThreshold;
      const above = rms > activeThreshold;

      if (above) {
        onsetDurationMs += elapsed;

        if (!inSpeech && onsetDurationMs >= cfg.minOnsetMs) {
          inSpeech = true;
          if (!speechStartedAt) speechStartedAt = now;
        }

        if (inSpeech) {
          lastSpeechAt = now;
          speechDurationMs += elapsed;
        }
      } else {
        onsetDurationMs = 0;
        inSpeech = false;

        // Track ambient noise only during non-speech windows.
        // Drop faster when the room gets quieter; rise gently so speech tails
        // don't push the noise floor artificially high.
        const alpha = rms < noiseFloor ? 0.15 : 0.04;
        noiseFloor = clamp(noiseFloor * (1 - alpha) + rms * alpha, 0.001, 0.03);
      }

      const next = thresholds();
      let stopReason: VadStepResult["stopReason"] = "none";

      if (speechStartedAt > 0 && !inSpeech && now - lastSpeechAt > cfg.endSilenceMs) {
        stopReason = "end_silence";
      } else if (speechStartedAt > 0 && now - speechStartedAt > cfg.maxUtteranceMs) {
        stopReason = "max_length";
      } else if (!speechStartedAt && now - startedAt > cfg.idleTimeoutMs) {
        stopReason = "idle_timeout";
      }

      return {
        rms,
        noiseFloor,
        startThreshold: next.startThreshold,
        continueThreshold: next.continueThreshold,
        speaking: inSpeech,
        hasSpeech: speechDurationMs >= cfg.minSpeechMs,
        speechDurationMs,
        shouldStop: stopReason !== "none",
        stopReason,
      };
    },
  };
}

/**
 * Enable browser DSP flags (echoCancellation, noiseSuppression,
 * autoGainControl) only when reported as supported.
 */
export function buildAudioConstraints(
  supported: Partial<MediaTrackSupportedConstraints> | undefined,
  includeMono = true
): MediaTrackConstraints {
  const constraints: MediaTrackConstraints = {};
  if (!supported) {
    if (includeMono) constraints.channelCount = 1;
    constraints.echoCancellation = true;
    constraints.noiseSuppression = true;
    constraints.autoGainControl = true;
    return constraints;
  }

  if (includeMono && supported.channelCount) constraints.channelCount = 1;
  if (supported.echoCancellation) constraints.echoCancellation = true;
  if (supported.noiseSuppression) constraints.noiseSuppression = true;
  if (supported.autoGainControl) constraints.autoGainControl = true;

  return constraints;
}

const MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
  "audio/mp4",
];

/** Select the first MIME type supported by MediaRecorder, or "" for default. */
export function selectSupportedMimeType(
  isSupported?: (mimeType: string) => boolean
): string {
  if (!isSupported) return "";
  for (const candidate of MIME_CANDIDATES) {
    try {
      if (isSupported(candidate)) return candidate;
    } catch {
      // Ignore browser-specific errors from isTypeSupported.
    }
  }
  return "";
}

/** Map a recorded MIME type to a safe upload filename extension. */
export function extensionForMime(mimeType: string): string {
  const base = (mimeType || "").split(";")[0].trim().toLowerCase();
  if (base.includes("ogg")) return "ogg";
  if (base.includes("mp4") || base.includes("m4a")) return "m4a";
  if (base.includes("wav")) return "wav";
  if (base.includes("mpeg") || base.includes("mp3")) return "mp3";
  if (base.includes("flac")) return "flac";
  return "webm";
}
