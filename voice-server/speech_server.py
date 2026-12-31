import asyncio
import json
import os
import signal
import sys
from pathlib import Path

try:
    from vosk import KaldiRecognizer, Model, SetLogLevel
    from websockets.asyncio.server import serve
    from websockets.exceptions import ConnectionClosed
except ImportError as exc:
    print(
        f"[vosk] ERROR: Missing Python dependency ({exc}). "
        "Install with: pip install -r voice-server/requirements.txt",
        file=sys.stderr,
        flush=True,
    )
    sys.exit(2)

SetLogLevel(-1)

SERVER_DIR = Path(__file__).resolve().parent
REPO_ROOT = SERVER_DIR.parent
DEFAULT_MODEL_NAME = "vosk-model-small-en-in-0.4"
DEFAULT_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:5174",
    "http://127.0.0.1:5174",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
]


def parse_port(raw: str | None, fallback: int = 3002) -> int:
    if not raw:
        return fallback
    try:
        value = int(raw)
        if 1 <= value <= 65535:
            return value
    except ValueError:
        pass
    print(f"[vosk] WARN: Invalid VOSK_PORT={raw!r}; using {fallback}.", flush=True)
    return fallback


def parse_origins(raw: str | None) -> list[str]:
    if not raw or not raw.strip():
        return list(DEFAULT_ORIGINS)
    items = [item.strip() for item in raw.split(",") if item.strip()]
    return items or list(DEFAULT_ORIGINS)


def resolve_model_path() -> Path | None:
    candidates: list[Path] = []
    env_path = os.environ.get("VOSK_MODEL_PATH", "").strip()
    if env_path:
        candidates.append(Path(env_path).expanduser())

    # Prefer a local model directory inside voice-server/ (gitignored) if provided,
    # otherwise reuse the existing sibling Vocal-Chess-Voice-Test model without duplicating it.
    sibling_dir = REPO_ROOT.parent / "Vocal-Chess-Voice-Test"
    candidates.extend([
        SERVER_DIR / "models" / DEFAULT_MODEL_NAME,
        sibling_dir / "models" / DEFAULT_MODEL_NAME,
        sibling_dir / DEFAULT_MODEL_NAME,
    ])

    for candidate in candidates:
        if candidate.is_dir():
            return candidate.resolve()
    return None


HOST = os.environ.get("VOSK_HOST", "127.0.0.1").strip() or "127.0.0.1"
PORT = parse_port(os.environ.get("VOSK_PORT"), 3002)
ORIGINS = parse_origins(os.environ.get("VOSK_ALLOWED_ORIGINS"))

# ---------------------------------------------------------------------------
# Constrained chess + accessibility + coaching grammar
# ---------------------------------------------------------------------------
pieces = [
    "pawn", "knight", "night", "horse", "horses",
    "bishop", "rook", "queen", "king",
]

numbers = [
    "one", "two", "three", "four",
    "five", "six", "seven", "eight",
]

squares = [
    f"{letter} {number}"
    for letter in "abcdefgh"
    for number in numbers
]

grammar = [
    "new game",
    "restart game",
    "reset game",
    "undo",
    "undo move",
    "undo last move",
    "undo my last move",
    "take back",
    "take back last move",
    "read moves",
    "read my moves",
    "show move history",
    "history",
    "what happened",
    "castle",
    "castle kingside",
    "castle king side",
    "kingside castle",
    "short castle",
    "short castling",
    "castling kingside",
    "castle queenside",
    "castle queen side",
    "queenside castle",
    "long castle",
    "long castling",
    "castling queenside",
    "en passant",
    "yes",
    "yes yes",
    "no",
    "confirm",
    "cancel",
    "never mind",
    "option one",
    "option two",
    "option three",
    "option four",
    "promote to queen",
    "promote to rook",
    "promote to bishop",
    "promote to knight",
    "promote to horse",
    "[unk]",
]

grammar.extend(squares)

for piece in pieces:
    for square in squares:
        grammar.extend([
            f"{piece} {square}",
            f"{piece} to {square}",
            f"{piece} takes {square}",
            f"move my {piece} to {square}",
        ])

for source in squares:
    for destination in squares:
        if source != destination:
            grammar.extend([
                f"{source} to {destination}",
                f"{source} {destination}",
            ])

# Read-only accessibility questions
grammar.extend([
    "describe the board", "describe board", "read the board", "board position",
    "whose turn is it", "whose turn", "who moves next", "turn",
    "where is my king", "where is the white king", "where is the black king",
    "where is white king", "where is black king",
    "repeat last move", "repeat the last move", "last move", "what was the last move",
    "read history", "read the history", "move history", "help", "voice help",
    "available commands", "game status", "status", "am i in check",
])
for number in numbers:
    grammar.extend([f"describe rank {number}", f"read rank {number}"])
for square in squares:
    grammar.extend([
        f"what is on {square}", f"what is at {square}",
        f"describe square {square}", f"read square {square}",
        f"legal moves from {square}", f"legal moves for {square}",
        f"possible moves from {square}", f"moves from {square}",
    ])

# Shared voice navigation and hands-free game management
grammar.extend([
    "start playing", "start chess", "play chess", "choose mode", "choose a mode",
    "choose your mode", "change mode", "back to modes", "go home", "back to home", "home page",
    "play computer", "play the computer", "play against computer", "computer opponent",
    "play with a friend", "play with friend", "two player", "two players",
    "pause game", "pause the game", "resume game", "resume the game", "continue game",
    "fullscreen", "full screen", "enter fullscreen", "enter full screen", "exit fullscreen", "exit full screen",
    "analyze game", "analyse game", "analyze the game", "back to board", "close results",
    "animations on", "animations off", "enable animations", "disable animations",
    "cancel command", "start new game", "pause", "resume", "home", "mode selection",
    "physical mode", "visual mode", "physical", "visual",
])
for mode in ["visually impaired", "physically disabled", "beginner", "normal"]:
    grammar.extend([mode, f"{mode} mode", f"select {mode} mode", f"choose {mode} mode", f"open {mode} mode"])

# Beginner coach: read-only questions and explicit coaching settings
grammar.extend([
    "hint", "give me a hint", "show hint", "show me a hint", "suggest a move",
    "what should i do", "what should i play", "recommend a move",
    "hide hint", "clear hint", "hints on", "hints off", "enable hints", "disable hints",
    "explain last move", "explain the last move", "why this move",
    "opening tips", "opening principles", "how to start",
    "what is castling", "explain castling", "how to castle",
    "what is check", "what is checkmate", "explain checkmate",
    "tactics", "tactical tips", "what is a fork",
    "pawn promotion", "what is promotion", "chess rules", "how to play chess",
    "coach help", "learning help",
    "easy", "medium", "hard", "expert",
    "easy difficulty", "medium difficulty", "hard difficulty", "expert difficulty",
])

# Milestone 3.1 / 3.2 agent commands, contextual follow-ups & side switching
# Kept intentionally compact (~60 entries) to preserve recognition accuracy.
grammar.extend([
    "why", "why is that", "why that move", "reason",
    "explain that again", "repeat that", "say that again", "what did you say",
    "explain it more simply", "explain that more simply", "simpler",
    "in simple words", "for a beginner", "make it simpler",
    "what happened in my previous move", "what happened in my last move",
    "explain my previous move", "explain my last move", "my last move",
    "is there a better move", "better move", "any better move", "compare moves",
    "any threats", "threats", "what are the threats", "hanging pieces",
    "tactics here", "check threats", "find tactics",
    "evaluate", "evaluate position", "who is winning", "how am i doing",
    "position summary", "check my position", "summary",
    "play as white", "play as black", "switch to white", "switch to black",
    "practice", "give me a puzzle", "next puzzle", "practice hint",
])
for _piece in ["pawn", "knight", "horse", "bishop", "rook", "queen", "king"]:
    grammar.extend([
        f"what about my {_piece}",
        f"how is my {_piece}",
        f"check my {_piece}",
    ])

GRAMMAR_JSON = json.dumps(list(dict.fromkeys(grammar)))
session_lock = asyncio.Lock()
model: Model | None = None


async def handle_client(websocket):
    if session_lock.locked():
        await websocket.send(json.dumps({
            "type": "error",
            "message": "Voice service is busy",
        }))
        await websocket.close(code=1013, reason="Voice service is busy")
        return

    async with session_lock:
        print("[vosk] Client connected", flush=True)

        try:
            start_message = await asyncio.wait_for(websocket.recv(), timeout=10)
            if not isinstance(start_message, str):
                await websocket.close(code=1008, reason="Expected JSON start message")
                return

            config = json.loads(start_message)
            if not isinstance(config, dict):
                await websocket.close(code=1008, reason="Invalid start payload")
                return

            sample_rate = config.get("sampleRate")
            if (
                config.get("type") != "start"
                or type(sample_rate) is not int
                or not 16000 <= sample_rate <= 48000
            ):
                await websocket.close(code=1008, reason="Invalid audio configuration")
                return

            assert model is not None
            recognizer = KaldiRecognizer(model, sample_rate, GRAMMAR_JSON)
            recognizer.SetMaxAlternatives(3)

            await websocket.send(json.dumps({
                "type": "ready",
                "engine": "vosk",
            }))

            last_partial = ""

            async for message in websocket:
                if isinstance(message, str):
                    try:
                        command = json.loads(message)
                    except json.JSONDecodeError:
                        await websocket.send(json.dumps({
                            "type": "error",
                            "message": "Malformed control message",
                        }))
                        continue

                    if not isinstance(command, dict):
                        continue

                    if command.get("type") == "reset":
                        recognizer.Reset()
                        last_partial = ""
                        await websocket.send(json.dumps({"type": "reset"}))
                    elif command.get("type") == "ping":
                        await websocket.send(json.dumps({"type": "pong"}))
                    continue

                # Expect signed 16-bit LE mono PCM audio frames
                if not isinstance(message, (bytes, bytearray)) or len(message) == 0 or len(message) % 2 != 0:
                    continue

                if recognizer.AcceptWaveform(message):
                    result = json.loads(recognizer.Result())
                    alternatives = []

                    for item in result.get("alternatives", []):
                        transcript = str(item.get("text", "")).strip()
                        if transcript and "[unk]" not in transcript.lower():
                            alternatives.append({
                                "transcript": transcript,
                                "confidence": item.get("confidence", 0),
                            })

                    if alternatives:
                        print(f"[vosk] Recognized: {alternatives[0]['transcript']}", flush=True)
                        await websocket.send(json.dumps({
                            "type": "result",
                            "alternatives": alternatives,
                        }))
                    last_partial = ""
                else:
                    partial = json.loads(recognizer.PartialResult()).get("partial", "")
                    if partial != last_partial:
                        last_partial = partial
                        await websocket.send(json.dumps({
                            "type": "partial",
                            "text": partial,
                        }))

        except ConnectionClosed:
            pass
        except asyncio.TimeoutError:
            print("[vosk] Client start handshake timed out", flush=True)
        except Exception as error:
            print(f"[vosk] Recognition session error: {error}", file=sys.stderr, flush=True)
        finally:
            print("[vosk] Client disconnected", flush=True)


async def main() -> int:
    global model

    model_path = resolve_model_path()
    if model_path is None:
        print(
            "[vosk] ERROR: Vosk model directory not found.\n"
            f"Set VOSK_MODEL_PATH or place '{DEFAULT_MODEL_NAME}' under:\n"
            f"  - {SERVER_DIR / 'models' / DEFAULT_MODEL_NAME}\n"
            f"  - {REPO_ROOT.parent / 'Vocal-Chess-Voice-Test' / 'models' / DEFAULT_MODEL_NAME}",
            file=sys.stderr,
            flush=True,
        )
        return 2

    print(f"[vosk] Loading offline model from: {model_path}", flush=True)
    model = Model(str(model_path))

    stop_event = asyncio.Event()
    loop = asyncio.get_running_loop()

    def request_stop(*_args):
        stop_event.set()

    for sig_name in ("SIGINT", "SIGTERM"):
        sig = getattr(signal, sig_name, None)
        if sig is not None:
            try:
                loop.add_signal_handler(sig, request_stop)
            except NotImplementedError:
                # Windows event loops do not support add_signal_handler; use signal.signal.
                signal.signal(sig, lambda *_a: loop.call_soon_threadsafe(request_stop))

    async with serve(
        handle_client,
        HOST,
        PORT,
        origins=ORIGINS,
        max_size=65536,
    ):
        print("================================", flush=True)
        print("Vocal Chess Offline Voice Server (Vosk)", flush=True)
        print(f"[vosk] READY ws://{HOST}:{PORT} model={model_path.name}", flush=True)
        print(f"Allowed origins: {', '.join(ORIGINS)}", flush=True)
        print("Internet API: Not required", flush=True)
        print("================================", flush=True)
        await stop_event.wait()

    print("[vosk] Offline voice server stopped cleanly.", flush=True)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(asyncio.run(main()))
    except KeyboardInterrupt:
        print("[vosk] Offline voice server stopped.", flush=True)
