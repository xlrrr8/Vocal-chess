import React, { useEffect, useRef, useState } from "react";
import {
  buildAudioConstraints,
  computeRms,
  createAdaptiveVad,
  extensionForMime,
  selectSupportedMimeType,
} from "./audioVad";

import {
  MAX_TTS_GUARD_MS,
  getActiveNarrationId,
} from "./speech";
import type {
  NarrationEventDetail,
  SpeechAlternative,
  VoiceProvider,
  VoiceStatus,
} from "./speech";

const TTS_TAIL_COOLDOWN_MS = 550;
const HIGHPASS_CUTOFF_HZ = 85;
const VOSK_CONNECT_TIMEOUT_MS = 8000;
const MAX_GROQ_CONSECUTIVE_FAILURES = 3;
const MAX_BROWSER_RESTARTS = 5;

const requestMicStream = async (
  includeMono: boolean
): Promise<MediaStream> => {
  const supported =
    typeof navigator.mediaDevices?.getSupportedConstraints === "function"
      ? navigator.mediaDevices.getSupportedConstraints()
      : undefined;

  const preferred: MediaStreamConstraints = {
    audio: buildAudioConstraints(supported, includeMono),
  };

  try {
    return await navigator.mediaDevices.getUserMedia(preferred);
  } catch (error: any) {
    if (
      error?.name === "OverconstrainedError" ||
      error?.name === "TypeError"
    ) {
      return navigator.mediaDevices.getUserMedia({ audio: true });
    }
    throw error;
  }
};

const connectHighPassFilter = (
  context: AudioContext,
  source: MediaStreamAudioSourceNode
): AudioNode => {
  if (typeof context.createBiquadFilter !== "function") {
    return source;
  }
  const filter = context.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.value = HIGHPASS_CUTOFF_HZ;
  filter.Q.value = 0.707;
  source.connect(filter);
  return filter;
};

interface VoiceControllerProps {
  onTranscript: (
    transcript: string,
    alternatives?: SpeechAlternative[]
  ) => void;
  status: VoiceStatus;
  setStatus: (s: VoiceStatus) => void;
  onProviderChange?: (provider: VoiceProvider) => void;
}

const VoiceController: React.FC<VoiceControllerProps> = ({
  onTranscript,
  status,
  setStatus,
  onProviderChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const transcriptRef = useRef(onTranscript);
  const statusRef = useRef(setStatus);
  const providerRef = useRef(onProviderChange);
  const cooldownRef = useRef(0);

  const [message, setMessage] = useState("");
  const [active, setActive] = useState(false);
  const [provider, setProvider] = useState<VoiceProvider>("none");

  transcriptRef.current = onTranscript;
  statusRef.current = setStatus;
  providerRef.current = onProviderChange;

  const setActiveProvider = (next: VoiceProvider) => {
    setProvider(next);
    providerRef.current?.(next);
  };

  useEffect(() => {
    return () => {
      stopRef.current?.();
    };
  }, []);

  const startListening = () => {
    if (stopRef.current) return;

    let cancelled = false;
    let stream: MediaStream | null = null;
    let recordStream: MediaStream | null = null;
    let audioContext: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let recorder: MediaRecorder | null = null;
    let recognition: any = null;
    let request: AbortController | null = null;
    let timer: number | undefined;
    let frame: number | undefined;
    let browserFailed = false;
    let groqExhausted = false;
    let failures = 0;
    let rateLimitHits = 0;
    let rapidBrowserExits = 0;
    let noiseFloor: number | undefined;

    // Vosk is tried only on the local development site.
    let socket: WebSocket | null = null;
    let pcmNode: AudioWorkletNode | null = null;
    let silentOutput: GainNode | null = null;
    let voskTimeout: number | undefined;
    let voskReady = false;
    let voskPaused = false;
    let resetPending = false;
    let resumeAfter = 0;
    let narrationEpoch = 0;
    let narrationDeadline = 0;
    let narrationTailUntil = 0;
    let wasSpeaking = false;

    const localHost =
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";

    const releaseVosk = () => {
      window.clearTimeout(voskTimeout);
      voskReady = false;
      voskPaused = false;
      resetPending = false;
      if (pcmNode) {
        pcmNode.port.onmessage = null;
        pcmNode.disconnect();
        pcmNode = null;
      }
      silentOutput?.disconnect();
      silentOutput = null;
      if (socket) {
        const oldSocket = socket;
        socket = null;
        oldSocket.onopen = null;
        oldSocket.onmessage = null;
        oldSocket.onerror = null;
        oldSocket.onclose = null;
        oldSocket.close();
      }
    };

    const update = (state: VoiceStatus, text: string) => {
      if (cancelled) return;
      statusRef.current(state);
      setMessage(text);
    };

    const isNarrating = () => {
      const now = performance.now();
      if (now < narrationTailUntil) return true;

      const synthSpeaking =
        "speechSynthesis" in window &&
        (window.speechSynthesis.speaking ||
          window.speechSynthesis.pending);

      if (synthSpeaking) {
        // Guard against stuck speechSynthesis engines that never emit onend.
        if (narrationDeadline > 0 && now > narrationDeadline) {
          narrationDeadline = 0;
          wasSpeaking = false;
          return false;
        }
        wasSpeaking = true;
        return true;
      }

      if (wasSpeaking) {
        wasSpeaking = false;
        narrationDeadline = 0;
        narrationTailUntil = Math.max(
          narrationTailUntil,
          now + TTS_TAIL_COOLDOWN_MS
        );
        return true;
      }

      return false;
    };

    const schedule = (fn: () => void, delay: number) => {
      window.clearTimeout(timer);

      timer = window.setTimeout(() => {
        if (!cancelled) fn();
      }, delay);
    };

    const discardRecording = () => {
      if (frame !== undefined) cancelAnimationFrame(frame);

      if (recorder) {
        recorder.onstop = null;
        if (recorder.state !== "inactive") recorder.stop();
        recorder = null;
      }
    };

    const releaseCapture = () => {
      releaseVosk();
      discardRecording();

      recordStream = null;
      stream?.getTracks().forEach(track => track.stop());
      stream = null;

      audioContext?.close().catch(() => { });
      audioContext = null;
      analyser = null;
    };

    const cleanup = () => {
      cancelled = true;

      window.clearTimeout(timer);
      request?.abort();

      if (recognition) {
        recognition.onend = null;
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.abort();
        recognition = null;
      }

      releaseCapture();

      window.removeEventListener(
        "vocal-chess-narration",
        pauseForNarration
      );

      stopRef.current = null;
    };

    const finish = (error: string) => {
      cleanup();
      setActive(false);
      setActiveProvider("none");
      statusRef.current("error");
      setMessage(error);
    };

    const pauseForNarration = (event: Event) => {
      if (cancelled) return;

      const detail = (event as CustomEvent<NarrationEventDetail>)?.detail;
      const now = performance.now();

      if (detail?.phase === "end") {
        // Ignore end events emitted by a cancelled/superseded utterance.
        if (detail.id !== undefined && detail.id !== getActiveNarrationId()) {
          return;
        }
        wasSpeaking = false;
        narrationDeadline = 0;
        narrationTailUntil = Math.max(
          narrationTailUntil,
          now + TTS_TAIL_COOLDOWN_MS
        );
        resumeAfter = Math.max(resumeAfter, narrationTailUntil);
        return;
      }

      narrationEpoch++;
      wasSpeaking = true;
      const guardMs = Number.isFinite(detail?.maxDurationMs)
        ? Math.min(MAX_TTS_GUARD_MS, Math.max(2000, detail!.maxDurationMs!))
        : MAX_TTS_GUARD_MS;
      narrationDeadline = now + guardMs;
      narrationTailUntil = Math.max(
        narrationTailUntil,
        now + TTS_TAIL_COOLDOWN_MS
      );

      if (socket) {
        // Drop audio and already queued recognition results during TTS.
        voskPaused = true;
        resumeAfter = Math.max(resumeAfter, now + TTS_TAIL_COOLDOWN_MS);
      } else if (recognition) {
        recognition.abort();
      } else if (recorder) {
        discardRecording();
        schedule(startChunk, TTS_TAIL_COOLDOWN_MS);
      }
    };

    const waitForGroq = () => {
      releaseCapture();

      if (groqExhausted) {
        finish("Voice recognition unavailable. Click the mic to retry.");
        return;
      }

      if (Date.now() >= cooldownRef.current) {
        void startGroq();
        return;
      }

      setActiveProvider("groq");

      const remaining = Math.max(
        0,
        cooldownRef.current - Date.now()
      );

      update(
        "processing",
        `Voice service cooling down: ${Math.ceil(
          remaining / 1000
        )} seconds`
      );

      schedule(() => {
        if (Date.now() < cooldownRef.current) {
          waitForGroq();
        } else {
          void startGroq();
        }
      }, 1000);
    };

    const fallback = () => {
      releaseCapture();

      const browser = window as any;
      const SpeechRecognition =
        browser.SpeechRecognition ||
        browser.webkitSpeechRecognition;

      if (!SpeechRecognition || browserFailed) {
        waitForGroq();
        return;
      }

      if (isNarrating()) {
        schedule(fallback, 150);
        return;
      }

      try {
        const recognizer = new SpeechRecognition();

        recognition = recognizer;
        recognizer.lang = "en-IN";
        recognizer.continuous = false;
        recognizer.interimResults = false;
        recognizer.maxAlternatives = 5;

        let delivered = false;
        const sessionStartedAt = performance.now();

        recognizer.onresult = (event: any) => {
          if (cancelled || delivered || isNarrating()) return;

          const result = event.results[event.resultIndex ?? 0];

          if (!result?.isFinal) return;

          const alternatives: SpeechAlternative[] = Array.from(
            result as ArrayLike<{ transcript: string; confidence: number }>
          )
            .map(value => ({
              transcript: value.transcript.trim(),
              confidence: value.confidence,
            }))
            .filter(value => value.transcript.length > 0);

          if (alternatives.length === 0) return;

          // Serialize so saved console logs contain actual words.
          // Keep transcription diagnostics on the local development site.
          if (localHost) {
            console.log(
              "Speech alternatives:",
              JSON.stringify(alternatives)
            );
          }

          rapidBrowserExits = 0;
          delivered = true;

          // Send one event with all candidates, never one per move.
          transcriptRef.current(
            alternatives[0].transcript,
            alternatives
          );
        };

        recognizer.onerror = (event: any) => {
          if (cancelled) return;

          const err = String(event?.error || "");
          if (err === "no-speech" || err === "aborted") {
            return;
          }

          console.warn("Browser recognition error:", err);

          if (err === "not-allowed" || err === "service-not-allowed") {
            finish("Microphone permission denied. Allow mic access and click to retry.");
            return;
          }

          if (err === "audio-capture") {
            finish("No microphone detected. Check your device and click to retry.");
            return;
          }

          browserFailed = true;
          // Do not inject an artificial delay before trying the Groq proxy when
          // Browser Speech fails with a transient error such as "network".
          if (err !== "network") {
            cooldownRef.current = Math.max(
              cooldownRef.current,
              Date.now() + 2000
            );
          }
        };

        recognizer.onend = () => {
          recognition = null;

          if (cancelled) return;

          if (browserFailed) {
            waitForGroq();
            return;
          }

          const lastedMs = performance.now() - sessionStartedAt;
          if (delivered || lastedMs > 2000) {
            rapidBrowserExits = 0;
          } else {
            rapidBrowserExits++;
          }

          if (rapidBrowserExits >= MAX_BROWSER_RESTARTS) {
            browserFailed = true;
            if (groqExhausted) {
              finish("Browser speech stopped repeatedly. Click the mic to retry.");
            } else {
              waitForGroq();
            }
            return;
          }

          const restartDelay =
            rapidBrowserExits > 1
              ? Math.min(2000, 300 * 2 ** (rapidBrowserExits - 1))
              : 150;
          schedule(fallback, restartDelay);
        };

        setActiveProvider("browser");
        update(
          "listening",
          "Listening through browser recognition..."
        );

        recognizer.start();
      } catch {
        recognition = null;
        browserFailed = true;
        waitForGroq();
      }
    };

    const transcribe = async (blob: Blob) => {
      if (cancelled) return;

      update("processing", "Recognizing your move...");

      const formData = new FormData();
      const uploadExt = extensionForMime(blob.type);
      formData.append("file", blob, `audio.${uploadExt}`);

      const controller = new AbortController();
      request = controller;
      const epoch = narrationEpoch;

      const timeout = window.setTimeout(
        () => controller.abort(),
        35000
      );

      try {
        const response = await fetch("/api/transcribe", {
          method: "POST",
          body: formData,
          signal: controller.signal,
        });

        if (cancelled) return;

        const rawBody = await response.text();
        let data: any = {};
        if (rawBody) {
          try {
            data = JSON.parse(rawBody);
          } catch {
            data = {};
          }
        }

        if (cancelled) return;

        if (response.status === 429) {
          rateLimitHits++;
          const seconds = Number(
            data.retryAfter ||
            response.headers.get("Retry-After") ||
            60
          );

          const retry = Number.isFinite(seconds)
            ? Math.max(1, Math.min(3600, seconds))
            : 60;

          cooldownRef.current =
            Date.now() + retry * 1000;

          if (rateLimitHits >= MAX_GROQ_CONSECUTIVE_FAILURES && browserFailed) {
            groqExhausted = true;
            finish("Voice service rate limit reached. Please wait and click the mic to retry.");
            return;
          }

          fallback();
          return;
        }

        if (!response.ok) {
          throw new Error(
            data.error || `Voice error ${response.status}`
          );
        }

        failures = 0;
        rateLimitHits = 0;

        const text =
          typeof data.text === "string"
            ? data.text.trim()
            : "";

        if (text && epoch === narrationEpoch && !isNarrating()) {
          transcriptRef.current(text);
        }

        schedule(startChunk, 350);

      } catch (error) {
        if (cancelled) return;

        console.error("Voice recognition:", error);

        failures++;

        if (failures >= MAX_GROQ_CONSECUTIVE_FAILURES) {
          groqExhausted = true;
          if (browserFailed) {
            finish("Voice recognition service unavailable. Click the mic to retry.");
            return;
          }
        }

        cooldownRef.current =
          Date.now() +
          Math.min(30000, 2000 * 2 ** failures);

        fallback();

      } finally {
        window.clearTimeout(timeout);
        if (request === controller) request = null;
      }
    };

    const startChunk = () => {
      if (cancelled || !stream || !analyser) return;

      if (isNarrating()) {
        update("processing", "Waiting for narration...");
        schedule(startChunk, 250);
        return;
      }

      const chunks: Blob[] = [];
      const startedAt = performance.now();
      const vad = createAdaptiveVad(startedAt, noiseFloor);
      let hasSpeech = false;

      const mimeType = selectSupportedMimeType(
        typeof MediaRecorder.isTypeSupported === "function"
          ? type => MediaRecorder.isTypeSupported(type)
          : undefined
      );

      try {
        const sourceStream = recordStream || stream;
        const currentRecorder = mimeType
          ? new MediaRecorder(sourceStream, { mimeType })
          : new MediaRecorder(sourceStream);

        recorder = currentRecorder;

        currentRecorder.ondataavailable = event => {
          if (event.data.size > 0) {
            chunks.push(event.data);
          }
        };

        currentRecorder.onstop = () => {
          recorder = null;
          noiseFloor = vad.getNoiseFloor();

          if (cancelled) return;

          if (!hasSpeech || isNarrating()) {
            schedule(startChunk, 120);
            return;
          }

          const resolvedMime =
            currentRecorder.mimeType || mimeType || "audio/webm";
          const blob = new Blob(chunks, {
            type: resolvedMime,
          });

          if (blob.size > 0) {
            void transcribe(blob);
          } else {
            schedule(startChunk, 150);
          }
        };

        currentRecorder.onerror = () => {
          if (!cancelled) {
            cooldownRef.current = Date.now() + 10000;
            fallback();
          }
        };

        currentRecorder.start();

        update("listening", "Listening... speak your move");

        const samples = new Uint8Array(analyser.fftSize);
        const frequencies = new Uint8Array(analyser.frequencyBinCount);

        const monitor = () => {
          if (
            cancelled ||
            !analyser ||
            currentRecorder.state !== "recording"
          ) return;

          if (isNarrating()) {
            discardRecording();
            schedule(startChunk, 300);
            return;
          }

          analyser.getByteTimeDomainData(samples);
          const rms = computeRms(samples);
          const now = performance.now();
          const vadState = vad.step(rms, now);
          hasSpeech = vadState.hasSpeech;

          const canvas = canvasRef.current;
          const ctx = canvas?.getContext("2d");

          if (canvas && ctx) {
            analyser.getByteFrequencyData(frequencies);

            ctx.clearRect(
              0, 0, canvas.width, canvas.height
            );

            const barWidth = canvas.width / 32;

            for (let i = 0; i < 32; i++) {
              const index = Math.floor(
                i * frequencies.length / 32
              );

              const height = Math.max(
                2,
                frequencies[index] / 255 * canvas.height
              );

              ctx.fillStyle = vadState.speaking
                ? "#34d399"
                : "#6366f1";

              ctx.fillRect(
                i * barWidth,
                (canvas.height - height) / 2,
                barWidth * 0.7,
                height
              );
            }
          }

          if (vadState.shouldStop) {
            currentRecorder.stop();
            return;
          }

          frame = requestAnimationFrame(monitor);
        };

        monitor();

      } catch (error) {
        console.error("Microphone recording:", error);
        cooldownRef.current = Date.now() + 10000;
        fallback();
      }
    };

    const startVosk = async () => {
      if (cancelled) return;
      if (!localHost || location.protocol !== "http:") {
        fallback();
        return;
      }

      update("processing", "Connecting to offline Vosk...");
      const failVosk = (reason: string) => {
        if (cancelled) return;
        console.warn("Vosk unavailable:", reason);
        releaseCapture();
        fallback();
      };

      try {
        const AudioContextClass = window.AudioContext ||
          (window as any).webkitAudioContext;
        // Create/resume in the original microphone click gesture.
        const context: AudioContext = new AudioContextClass();
        audioContext = context;
        await context.resume();
        if (cancelled) return;

        if (!context.audioWorklet ||
          context.sampleRate < 16000 || context.sampleRate > 48000) {
          failVosk("Unsupported audio configuration");
          return;
        }

        const mic = await requestMicStream(true);
        if (cancelled || audioContext !== context) {
          mic.getTracks().forEach(track => track.stop());
          return;
        }
        stream = mic;

        // A small inline worklet avoids adding another project file.
        // PCM format: mono, signed 16-bit, little-endian, native sample rate.
        const workletCode = `
          class ChessPCM extends AudioWorkletProcessor {
            constructor() {
              super();
              this.buffer = new ArrayBuffer(4096);
              this.view = new DataView(this.buffer);
              this.offset = 0;
            }
            process(inputs) {
              const channel = inputs[0] && inputs[0][0];
              if (!channel) return true;
              for (let i = 0; i < channel.length; i++) {
                const sample = Math.max(-1, Math.min(1, channel[i]));
                this.view.setInt16(this.offset, sample < 0
                  ? sample * 32768 : sample * 32767, true);
                this.offset += 2;
                if (this.offset === this.buffer.byteLength) {
                  this.port.postMessage(this.buffer, [this.buffer]);
                  this.buffer = new ArrayBuffer(4096);
                  this.view = new DataView(this.buffer);
                  this.offset = 0;
                }
              }
              return true;
            }
          }
          registerProcessor("chess-pcm", ChessPCM);
        `;
        const url = URL.createObjectURL(
          new Blob([workletCode], { type: "text/javascript" })
        );
        try {
          await context.audioWorklet.addModule(url);
        } finally {
          URL.revokeObjectURL(url);
        }
        if (cancelled || audioContext !== context) return;

        const source = context.createMediaStreamSource(mic);
        const filtered = connectHighPassFilter(context, source);
        const meter = context.createAnalyser();
        meter.fftSize = 512;
        analyser = meter;
        filtered.connect(meter);

        const node = new AudioWorkletNode(context, "chess-pcm", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [1],
          channelCount: 1,
        });
        pcmNode = node;
        const mute = context.createGain();
        mute.gain.value = 0;
        silentOutput = mute;
        filtered.connect(node).connect(mute).connect(context.destination);

        const ws = new WebSocket("ws://127.0.0.1:3002");
        socket = ws;
        const current = () => !cancelled && socket === ws;
        voskTimeout = window.setTimeout(() => {
          if (current()) failVosk("Connection timed out");
        }, VOSK_CONNECT_TIMEOUT_MS);

        ws.onopen = () => {
          if (!current()) return;
          ws.send(JSON.stringify({
            type: "start", sampleRate: context.sampleRate,
          }));
        };

        node.onprocessorerror = () => {
          if (current()) failVosk("Audio processor stopped");
        };

        // Pause throughout narration, then reset Vosk before accepting
        // any new audio so that an old or partial move cannot leak through.
        node.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
          if (!current() || !voskReady || ws.readyState !== WebSocket.OPEN) return;

          if (isNarrating()) {
            voskPaused = true;
            resumeAfter = Math.max(
              resumeAfter,
              performance.now() + TTS_TAIL_COOLDOWN_MS
            );
            return;
          }
          if (voskPaused) {
            if (performance.now() < resumeAfter || resetPending) return;
            resetPending = true;
            ws.send(JSON.stringify({ type: "reset" }));
            window.clearTimeout(voskTimeout);
            voskTimeout = window.setTimeout(() => {
              if (current() && resetPending) failVosk("Reset timed out");
            }, 5000);
            return;
          }
          if (resetPending) return;

          if (ws.bufferedAmount > 256 * 1024) {
            // Do not feed stale audio or silently truncate a move.
            failVosk("Audio connection is too slow");
            return;
          }
          ws.send(event.data);
        };

        ws.onmessage = (event: MessageEvent) => {
          if (!current() || typeof event.data !== "string") return;
          try {
            const data = JSON.parse(event.data);
            if (data.type === "ready") {
              window.clearTimeout(voskTimeout);
              voskReady = true;
              setActiveProvider("vosk");
              update("listening", "Listening offline through Vosk...");
              if (localHost) {
                console.log("Vosk connected:", context.sampleRate, "Hz");
              }
              return;
            }
            if (data.type === "reset") {
              if (!resetPending) return;
              window.clearTimeout(voskTimeout);
              resetPending = false;
              if (!isNarrating() && performance.now() >= resumeAfter) {
                voskPaused = false;
              }
              return;
            }
            if (data.type === "error") {
              failVosk(String(data.message || data.error || "Server error"));
              return;
            }
            if (data.type !== "result" || !voskReady ||
              voskPaused || resetPending || isNarrating()) return;

            if (!Array.isArray(data.alternatives)) return;
            const alternatives: SpeechAlternative[] = data.alternatives
              .filter((item: any) => typeof item?.transcript === "string")
              .map((item: any) => ({
                transcript: item.transcript.trim(),
                confidence: Number.isFinite(item.confidence) ? item.confidence : 0,
              }))
              .filter((item: SpeechAlternative) =>
                item.transcript && !/\[unk\]/i.test(item.transcript)
              );
            if (!alternatives.length) return;
            if (localHost) {
              console.log("Vosk alternatives:", JSON.stringify(alternatives));
            }
            transcriptRef.current(alternatives[0].transcript, alternatives);
          } catch (error) {
            console.warn("Vosk message:", error);
          }
        };

        ws.onerror = () => {
          if (current()) failVosk("Local server could not be reached");
        };
        ws.onclose = () => {
          if (current()) failVosk("Local server disconnected");
        };

        const draw = () => {
          if (!current()) return;
          const canvas = canvasRef.current;
          const ctx = canvas?.getContext("2d");
          if (canvas && ctx) {
            const values = new Uint8Array(meter.frequencyBinCount);
            meter.getByteFrequencyData(values);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            const width = canvas.width / 32;
            ctx.fillStyle = voskPaused ? "#64748b" : "#34d399";
            for (let i = 0; i < 32; i++) {
              const height = Math.max(2,
                values[Math.floor(i * values.length / 32)] / 255 * canvas.height);
              ctx.fillRect(i * width, (canvas.height - height) / 2,
                width * 0.7, height);
            }
          }
          frame = requestAnimationFrame(draw);
        };
        draw();
      } catch (error) {
        if (!cancelled) failVosk(String(error));
      }
    };

    const startGroq = async () => {
      if (cancelled) return;

      if (Date.now() < cooldownRef.current) {
        fallback();
        return;
      }

      setActiveProvider("groq");
      update("processing", "Starting microphone...");

      try {
        const mic = await requestMicStream(false);

        if (cancelled) {
          mic.getTracks().forEach(track => track.stop());
          return;
        }

        stream = mic;

        const AudioContextClass =
          window.AudioContext ||
          (window as any).webkitAudioContext;

        audioContext = new AudioContextClass();
        await audioContext!.resume();

        if (cancelled || !audioContext) return;

        analyser = audioContext.createAnalyser();
        analyser.fftSize = 512;

        const source = audioContext.createMediaStreamSource(mic);
        const filtered = connectHighPassFilter(audioContext, source);
        filtered.connect(analyser);

        if (typeof audioContext.createMediaStreamDestination === "function") {
          const filteredDestination = audioContext.createMediaStreamDestination();
          filtered.connect(filteredDestination);
          recordStream = filteredDestination.stream;
        } else {
          recordStream = mic;
        }

        startChunk();

      } catch (error) {
        if (cancelled) return;

        console.error("Microphone access:", error);
        finish("Microphone unavailable. Check permissions.");
      }
    };

    stopRef.current = cleanup;
    setActive(true);

    window.addEventListener(
      "vocal-chess-narration",
      pauseForNarration
    );

    void startVosk();
  };

  const toggleRecording = () => {
    if (stopRef.current) {
      stopRef.current();
      setActive(false);
      setActiveProvider("none");
      setStatus("idle");
      setMessage("");
    } else {
      startListening();
    }
  };

  const toggleRef = useRef(toggleRecording);
  toggleRef.current = toggleRecording;

  // Broadcast live mic state for in-container fullscreen mic button.
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("vocal-chess-mic-state", {
        detail: { active, status, provider },
      })
    );
  }, [active, status, provider]);

  // Global keyboard shortcut (Ctrl+M) and fullscreen mic button toggle event.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== "m") return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) {
          return;
        }
      }
      event.preventDefault();
      toggleRef.current();
    };
    const onToggleEvent = () => {
      toggleRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("vocal-chess-toggle-mic", onToggleEvent);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("vocal-chess-toggle-mic", onToggleEvent);
    };
  }, []);

  return (
    <div className="voice-controller-container" data-provider={provider}>
      <div className="mic-container">
        <canvas
          ref={canvasRef}
          width="160"
          height="48"
          className={`voice-visualizer${active ? "" : " voice-visualizer-idle"}`}
          aria-hidden="true"
        />

        <button
          className={`mic-button ${active ? "mic-button-active" : ""
            }`}
          onClick={toggleRecording}
          aria-label={
            active
              ? "Stop voice recognition"
              : "Start voice recognition"
          }
          aria-pressed={active}
          title={
            active
              ? "Stop listening (Ctrl+M)"
              : "Start hands-free gameplay (Ctrl+M)"
          }
        >
          {active ? (
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <rect
                x="5"
                y="5"
                width="14"
                height="14"
                rx="2"
              />
            </svg>
          ) : (
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" x2="12" y1="19" y2="22" />
            </svg>
          )}
        </button>
      </div>

      <div className="voice-status" role="status" aria-live="polite">
        {message ||
          (status === "idle"
            ? "Click mic or press Ctrl+M for Hands-Free"
            : status === "processing"
              ? "Processing..."
              : "Listening...")}
      </div>
    </div>
  );
};

export default VoiceController;
