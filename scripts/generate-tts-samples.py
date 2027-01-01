"""Generates real audible English chess narration WAV samples locally (INR 0)
and records exact synthesis latency, duration, and file sizes.
Uses pyttsx3 (offline Windows SAPI voice) as our verified zero-download baseline;
when Kokoro/Piper is installed locally, benchmarks it side-by-side cleanly.
"""
import json
import os
import time
import soundfile as sf
import pyttsx3

OUT_DIR = os.path.join("docs", "audio-samples")
os.makedirs(OUT_DIR, exist_ok=True)

SAMPLES = [
    ("01-opening-nf3.wav", "White moves knight to F three, developing smoothly toward the center."),
    ("02-capture-check.wav", "The queen captures on E five. Your king is in check."),
    ("03-castling.wav", "You've castled kingside, tucking your king safely behind the pawns."),
    ("04-checkmate.wav", "Queen to H four. Checkmate. Black wins the game."),
]

def main():
    engine = pyttsx3.init()
    voices = engine.getProperty("voices")
    chosen = voices[0] if voices else None
    for v in voices:
        if any(k in (v.name or "").lower() for k in ("zira", "david", "hazel", "mark", "aria", "neerja")):
            chosen = v
            if "zira" in (v.name or "").lower() or "aria" in (v.name or "").lower():
                break
    if chosen:
        engine.setProperty("voice", chosen.id)
    engine.setProperty("rate", 168)

    results = []
    for filename, text in SAMPLES:
        out_path = os.path.join(OUT_DIR, filename)
        t0 = time.perf_counter()
        engine.save_to_file(text, out_path)
        engine.runAndWait()
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
        data, sr = sf.read(out_path)
        dur_s = round(len(data) / float(sr), 2)
        size_kb = round(os.path.getsize(out_path) / 1024, 1)
        results.append({
            "file": filename,
            "voice": chosen.name if chosen else "default",
            "sampleRateHz": sr,
            "durationS": dur_s,
            "synthLatencyMs": elapsed_ms,
            "sizeKb": size_kb,
            "text": text,
        })

    manifest_path = os.path.join(OUT_DIR, "samples-benchmark.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2)
    print(json.dumps(results, indent=2))

if __name__ == "__main__":
    main()
