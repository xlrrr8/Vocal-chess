// Experimental, opt-in Piper Neural TTS Adapter (Zero Expenditure, Zero Auto-Download).
// Strictly separates optional neural speech synthesis from our primary zero-download
// Browser SpeechSynthesis engine so nothing ever breaks or downloads unexpectedly.
//
// STATUS:
//   - No ~63 MB ONNX voice binary is bundled in Git or fetched automatically.
//   - When enabled by the user without a configured local/CDN Piper host, reports
//     `fallback-browser` honestly and delegates cleanly to Browser SpeechSynthesis.

export interface PiperVoiceSpec {
  id: string;
  label: string;
  accent: "en-US" | "en-GB";
  approxDownloadMb: number;
  approxRamMb: number;
  license: string;
}

export const PIPER_CANDIDATE_VOICES: PiperVoiceSpec[] = [
  {
    id: "en_US-lessac-medium",
    label: "Lessac (Medium · US English)",
    accent: "en-US",
    approxDownloadMb: 63,
    approxRamMb: 180,
    license: "MIT runtime (rhasspy/piper) · CC0 / public-domain style voice dataset",
  },
  {
    id: "en_GB-alba-medium",
    label: "Alba (Medium · British English)",
    accent: "en-GB",
    approxDownloadMb: 63,
    approxRamMb: 180,
    license: "MIT runtime (rhasspy/piper) · Permissive research voice license",
  },
];

export type PiperAvailabilityStatus =
  | "disabled"
  | "checking"
  | "available"
  | "unavailable-fallback-browser";

export interface PiperProbeResult {
  status: PiperAvailabilityStatus;
  reason: string;
  endpointConfigured: boolean;
}

export function getPiperEndpoint(): string {
  try {
    const val = (typeof import.meta !== "undefined" && (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_PIPER_TTS_URL) || "";
    return val.trim().replace(/\/+$/, "");
  } catch {
    return "";
  }
}

export async function probePiperAvailability(
  endpoint = getPiperEndpoint(),
  signal?: AbortSignal
): Promise<PiperProbeResult> {
  if (!endpoint) {
    return {
      status: "unavailable-fallback-browser",
      endpointConfigured: false,
      reason: "No local Piper TTS server configured (browser SpeechSynthesis fallback active; zero 63 MB auto-download).",
    };
  }
  try {
    const res = await fetch(`${endpoint}/health`, {
      signal: signal ?? AbortSignal.timeout(2000),
    });
    if (res.ok) {
      return {
        status: "available",
        endpointConfigured: true,
        reason: "Local Piper neural TTS endpoint reachable.",
      };
    }
    return {
      status: "unavailable-fallback-browser",
      endpointConfigured: true,
      reason: `Piper endpoint returned HTTP ${res.status}; using browser SpeechSynthesis fallback.`,
    };
  } catch {
    return {
      status: "unavailable-fallback-browser",
      endpointConfigured: true,
      reason: "Piper endpoint unreachable; using browser SpeechSynthesis fallback.",
    };
  }
}

/**
 * Attempts to synthesize via an opt-in local Piper endpoint returning audio/wav.
 * Always resolves `false` on error/timeout so callers fall back cleanly to SpeechSynthesis.
 */
export async function trySpeakWithPiper(
  text: string,
  options: { endpoint?: string; voiceId?: string; volume?: number; signal?: AbortSignal } = {}
): Promise<boolean> {
  const endpoint = (options.endpoint ?? getPiperEndpoint()).trim();
  if (!endpoint || !text.trim() || typeof Audio === "undefined") return false;
  try {
    const res = await fetch(`${endpoint}/synthesize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: text.slice(0, 400), voice: options.voiceId || "en_US-lessac-medium" }),
      signal: options.signal ?? AbortSignal.timeout(5000),
    });
    if (!res.ok) return false;
    const blob = await res.blob();
    if (!blob.size) return false;
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.volume = Math.max(0, Math.min(1, options.volume ?? 1));
    await new Promise<void>((resolve, reject) => {
      audio.onended = () => {
        URL.revokeObjectURL(url);
        resolve();
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Audio playback failed"));
      };
      void audio.play().catch(reject);
    });
    return true;
  } catch {
    return false;
  }
}
