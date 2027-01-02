// Original, non-celebrity Voice Personalities for Vocal Chess.
// Maps cleanly to both free Browser SpeechSynthesis (accent + rate/pitch tuning)
// and optional client-side Kokoro-82M neural voices when enabled.

import type { NarrationAccent, NarrationVerbosity } from "../platform/preferences/preferencesStore";

export interface VoicePersonality {
  id: string;
  name: string;
  genderHint: "female" | "male" | "neutral";
  accent: NarrationAccent;
  accentLabel: string;
  kokoroVoiceId: string;
  rate: number;
  pitch: number;
  verbosity: NarrationVerbosity;
  description: string;
}

export const VOICE_PERSONALITIES: VoicePersonality[] = [
  {
    id: "calm-arbiter-in",
    name: "Calm Arbiter (Indian English)",
    genderHint: "female",
    accent: "en-IN",
    accentLabel: "Indian English",
    kokoroVoiceId: "af_heart",
    rate: 0.96,
    pitch: 1.0,
    verbosity: "brief",
    description: "Clear, composed move announcements suited for focused play and accessibility.",
  },
  {
    id: "warm-coach-in",
    name: "Warm Coach (Indian English)",
    genderHint: "male",
    accent: "en-IN",
    accentLabel: "Indian English",
    kokoroVoiceId: "am_michael",
    rate: 0.94,
    pitch: 0.96,
    verbosity: "conversational",
    description: "Encouraging conversational phrasing for beginners and guided practice.",
  },
  {
    id: "crisp-commentator-us",
    name: "Crisp Commentator (US English)",
    genderHint: "female",
    accent: "en-US",
    accentLabel: "US English",
    kokoroVoiceId: "af_bella",
    rate: 1.04,
    pitch: 1.02,
    verbosity: "conversational",
    description: "Energetic, modern broadcast pacing with natural coordinate cadence.",
  },
  {
    id: "classic-analyst-uk",
    name: "Classic Analyst (UK English)",
    genderHint: "male",
    accent: "en-GB",
    accentLabel: "UK English",
    kokoroVoiceId: "bm_george",
    rate: 0.92,
    pitch: 0.95,
    verbosity: "detailed",
    description: "Measured club-study narration including source and destination squares.",
  },
  {
    id: "patient-mentor-uk",
    name: "Patient Mentor (UK English)",
    genderHint: "female",
    accent: "en-GB",
    accentLabel: "UK English",
    kokoroVoiceId: "bf_emma",
    rate: 0.88,
    pitch: 1.0,
    verbosity: "detailed",
    description: "Unhurried, crystal-clear pronunciation ideal for visually impaired players.",
  },
];

export function getVoicePersonality(id: string): VoicePersonality {
  return VOICE_PERSONALITIES.find((p) => p.id === id) ?? VOICE_PERSONALITIES[0];
}
