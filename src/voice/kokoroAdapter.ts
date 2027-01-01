// Optional Client-Side Neural TTS powered by Kokoro-82M (`kokoro-js@1.2.1`, Apache-2.0).
// Strictly OPT-IN:
//   - Zero model weights are bundled into Git or auto-downloaded on page load.
//   - Discloses ~86 MB quantized ONNX (q8) download before user clicks Enable & Download.
//   - Performs WebGPU / WebAssembly / memory checks before loading.
//   - Loaded lazily via dynamic ESM import only on explicit opt-in.
//   - Automatically falls back to Browser SpeechSynthesis on any error or unsupported device.

export interface KokoroVoiceOption {
  id: string;
  label: string;
  accent: "en-US" | "en-GB";
  gender: "female" | "male";
}

export const KOKORO_LICENSE = "Apache-2.0";
export const KOKORO_MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
export const KOKORO_ESTIMATED_MB = 86;

export const KOKORO_VOICE_CATALOG: KokoroVoiceOption[] = [
  { id: "af_heart", label: "Heart (Natural · US)", accent: "en-US", gender: "female" },
  { id: "af_bella", label: "Bella (Warm · US)", accent: "en-US", gender: "female" },
  { id: "am_michael", label: "Michael (Clear · US)", accent: "en-US", gender: "male" },
  { id: "bf_emma", label: "Emma (Studio · UK)", accent: "en-GB", gender: "female" },
  { id: "bm_george", label: "George (Classic · UK)", accent: "en-GB", gender: "male" },
];

export interface KokoroDeviceSupport {
  supported: boolean;
  backend: "webgpu" | "wasm" | "none";
  deviceMemoryGb: number | null;
  reason: string;
}

export type KokoroRuntimeStatus = "idle" | "loading" | "ready" | "error";

export interface KokoroProgressEvent {
  status: string;
  progress?: number; // 0..100
  file?: string;
}

interface KokoroInstance {
  generate: (
    text: string,
    opts?: { voice?: string; speed?: number }
  ) => Promise<{ toWav?: () => ArrayBuffer; audio?: Float32Array; sampling_rate?: number }>;
}

const OPT_IN_STORAGE_KEY = "vocal-chess.v4.kokoro-optin";

let loadedInstance: KokoroInstance | null = null;
let loadedBackend: "webgpu" | "wasm" | null = null;
let activeAudio: HTMLAudioElement | null = null;
let activeUrl: string | null = null;
let runtimeStatus: KokoroRuntimeStatus = "idle";

export function checkKokoroDeviceSupport(): KokoroDeviceSupport {
  const hasWasm = typeof WebAssembly !== "undefined";
  const hasWebGpu = typeof navigator !== "undefined" && "gpu" in navigator;
  const memRaw =
    typeof navigator !== "undefined" && "deviceMemory" in navigator
      ? Number((navigator as { deviceMemory?: number }).deviceMemory || 0)
      : 0;
  const deviceMemoryGb = memRaw > 0 ? memRaw : null;

  if (!hasWasm && !hasWebGpu) {
    return {
      supported: false,
      backend: "none",
      deviceMemoryGb,
      reason: "Browser does not support WebAssembly or WebGPU. Browser SpeechSynthesis will be used.",
    };
  }
  if (deviceMemoryGb !== null && deviceMemoryGb < 2) {
    return {
      supported: false,
      backend: "none",
      deviceMemoryGb,
      reason: `Device reports low RAM (${deviceMemoryGb} GB). Keeping lightweight Browser SpeechSynthesis active.`,
    };
  }
  return {
    supported: true,
    backend: hasWebGpu ? "webgpu" : "wasm",
    deviceMemoryGb,
    reason: hasWebGpu
      ? "WebGPU detected — fast local neural inference available (~86 MB one-time cached download)."
      : "WebAssembly CPU fallback available (~86 MB one-time cached download; first sentence may take 1–3 s).",
  };
}

export function getKokoroRuntimeStatus(): { status: KokoroRuntimeStatus; backend: string | null } {
  return { status: runtimeStatus, backend: loadedBackend };
}

export function isKokoroReady(): boolean {
  return runtimeStatus === "ready" && loadedInstance !== null;
}

export function getKokoroOptIn(): { enabled: boolean; voiceId: string } {
  if (typeof window === "undefined") return { enabled: false, voiceId: "af_heart" };
  try {
    const raw = window.localStorage.getItem(OPT_IN_STORAGE_KEY);
    if (!raw) return { enabled: false, voiceId: "af_heart" };
    const parsed = JSON.parse(raw) as { enabled?: boolean; voiceId?: string };
    const voiceId = KOKORO_VOICE_CATALOG.some((v) => v.id === parsed.voiceId)
      ? parsed.voiceId!
      : "af_heart";
    return { enabled: Boolean(parsed.enabled), voiceId };
  } catch {
    return { enabled: false, voiceId: "af_heart" };
  }
}

export function saveKokoroOptIn(enabled: boolean, voiceId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      OPT_IN_STORAGE_KEY,
      JSON.stringify({ enabled, voiceId })
    );
  } catch {}
}

/** Explicitly downloads and initializes Kokoro-82M ONLY after user opt-in consent. */
export async function loadKokoroOptIn(
  onProgress?: (ev: KokoroProgressEvent) => void
): Promise<{ ok: boolean; backend?: "webgpu" | "wasm"; error?: string }> {
  if (loadedInstance && loadedBackend) {
    return { ok: true, backend: loadedBackend };
  }
  const support = checkKokoroDeviceSupport();
  if (!support.supported || support.backend === "none") {
    runtimeStatus = "error";
    return { ok: false, error: support.reason };
  }

  runtimeStatus = "loading";
  onProgress?.({ status: "Downloading Kokoro-82M runtime...", progress: 5 });

  try {
    // Dynamic ESM import keeps main app bundle at 0 kB Kokoro overhead.
    const cdnUrl = "https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm";
    const mod = (await import(/* @vite-ignore */ cdnUrl)) as {
      KokoroTTS: {
        from_pretrained: (
          modelId: string,
          opts: {
            dtype: string;
            device: "webgpu" | "wasm";
            progress_callback?: (info: { status?: string; progress?: number; file?: string }) => void;
          }
        ) => Promise<KokoroInstance>;
      };
    };

    const preferredDevice: "webgpu" | "wasm" = support.backend === "webgpu" ? "webgpu" : "wasm";
    const dtype = preferredDevice === "webgpu" ? "fp32" : "q8";

    const instance = await mod.KokoroTTS.from_pretrained(KOKORO_MODEL_ID, {
      dtype,
      device: preferredDevice,
      progress_callback: (info) => {
        onProgress?.({
          status: info.status || "Loading neural voice weights...",
          progress: typeof info.progress === "number" ? Math.round(info.progress) : undefined,
          file: info.file,
        });
      },
    });

    loadedInstance = instance;
    loadedBackend = preferredDevice;
    runtimeStatus = "ready";
    onProgress?.({ status: "Kokoro-82M neural voice ready.", progress: 100 });
    return { ok: true, backend: preferredDevice };
  } catch (err) {
    runtimeStatus = "error";
    return {
      ok: false,
      error:
        (err as Error)?.message ||
        "Could not load Kokoro-82M (offline or blocked CDN). Browser SpeechSynthesis remains active.",
    };
  }
}

export function cancelKokoro(): void {
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.src = "";
    } catch {}
    activeAudio = null;
  }
  if (activeUrl) {
    try {
      URL.revokeObjectURL(activeUrl);
    } catch {}
    activeUrl = null;
  }
}

/**
 * Generates and plays a sentence through loaded Kokoro-82M.
 * Returns `false` if unavailable so caller seamlessly falls back to SpeechSynthesis.
 */
export async function speakWithKokoro(
  text: string,
  options: { voiceId?: string; speed?: number; volume?: number } = {}
): Promise<boolean> {
  if (!loadedInstance || !text.trim() || typeof Audio === "undefined") return false;
  cancelKokoro();

  try {
    const out = await loadedInstance.generate(text.slice(0, 320), {
      voice: options.voiceId || "af_heart",
      speed: Math.max(0.7, Math.min(1.4, options.speed ?? 1.0)),
    });

    let blob: Blob | null = null;
    if (typeof out.toWav === "function") {
      blob = new Blob([out.toWav()], { type: "audio/wav" });
    }
    if (!blob || !blob.size) return false;

    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.volume = Math.max(0, Math.min(1, options.volume ?? 1));
    activeAudio = audio;
    activeUrl = url;

    await new Promise<void>((resolve, reject) => {
      audio.onended = () => {
        cancelKokoro();
        resolve();
      };
      audio.onerror = () => {
        cancelKokoro();
        reject(new Error("Kokoro audio playback error"));
      };
      void audio.play().catch(reject);
    });
    return true;
  } catch {
    cancelKokoro();
    return false;
  }
}
