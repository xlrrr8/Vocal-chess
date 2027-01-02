import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { GAME_MODES } from "./gameModes";
import type { GameMode } from "./gameModes";
import { answerAssistance, parseAssistance, positionStatus, spokenMove } from "./voiceAssistance";
import { Chess } from "chess.js";
import type { Move } from "chess.js";
import ChessBoard from "./ChessBoard";
import ConfirmDialog from "./components/ConfirmDialog";
import PromotionDialog from "./components/PromotionDialog";
import type { PromotionPiece } from "./components/PromotionDialog";
import { useAuth } from "./platform/auth/AuthContext";
import { loadAccountMemory, recordAccountMemory, summarizeMemoryForAgent } from "./platform/memory/accountMemory";
import { recordTelemetryEvent } from "./platform/admin/telemetry";
import LearningPracticePanel from "./components/LearningPracticePanel";
import {
  loadLearningProfile,
  recordExerciseCompleted,
  recordGamePlayed,
  resetLearningProfile,
  saveLearningProfile,
} from "./learning/learningProfile";
import type { LearningProfile } from "./learning/learningProfile";
import { selectNextExercise } from "./learning/practiceGenerator";
import type { PracticeExercise } from "./learning/practiceGenerator";
import { speak, repeatLastAnnouncement, stopSpeaking } from "./speech";
import { formatMoveForSpeech } from "./voice/ttsFormat";
import { usePreferences } from "./platform/preferences/PreferencesContext";
import { ChessPieceSvg, PIECE_STYLES } from "./chess/pieceStyles";
import { BOARD_THEMES } from "./chess/boardThemes";
import { CAMERA_PRESETS } from "./chess3d/cameraPresets";
import { detectWebGLSupport } from "./chess3d/webglDetect";
import { BoardThemeGallery, PieceStyleGallery } from "./components/VisualGalleries";
import type { BoardThemeId, CameraPresetPref, GraphicsQualityPref, PieceStyleId } from "./platform/preferences/preferencesStore";
const ChessBoard3D = React.lazy(() => import("./chess3d/ChessBoard3D"));
import { CONTROL_HELP, confirmation, parseControl } from "./handsFreeCommands";
import type { Control } from "./handsFreeCommands";
import type { SpeechAlternative } from "./speech";
import { useChessEngine } from "./hooks/useChessEngine";
import { useChessAgents } from "./hooks/useChessAgents";
import { useGamePersistence } from "./hooks/useGamePersistence";
import type { ChessStateSnapshot } from "./agents/chess/types";
import { ENGINE_BACKEND_LABELS } from "./engine/types";
import { formatEngineScore } from "./engine/uciParser";
import { scoreToWhiteEvalPercent } from "./engine/evalGauge";
import type { SavedGameRecord } from "./gamePersistence";
import BeginnerPanel from "./BeginnerPanel";
import type { CoachMessage } from "./BeginnerPanel";
import { parseCoach, suggestMove, explainMove, lesson, COACH_HELP } from "./beginnerCoach";
import type { Difficulty } from "./beginnerCoach";
import { playMoveSound, playCaptureSound, playCheckSound, playGameOverSound, playIllegalMoveSound } from "./sounds";
import { parseVoiceToMove, normalizeTranscript, NLPResult } from "./nlp";
import { isNaturalCancelMove, resolveRelationalMove } from "./chess/relationalNlp";

const PIECE_NAMES: Record<string, string> = {
  p: "pawn", n: "knight", b: "bishop",
  r: "rook", q: "queen", k: "king",
};

// Keep captures readable and compact regardless of the selected board/piece theme.
const CapturedPieces: React.FC<{
  pieces: NonNullable<Move["captured"]>[];
  color: "w" | "b";
  styleId: PieceStyleId;
  edge: number;
  label: string;
}> = ({ pieces, color, styleId, edge, label }) => {
  const groups = (["q", "r", "b", "n", "p"] as const)
    .map(type => ({ type, count: pieces.filter(p => p === type).length }))
    .filter(group => group.count > 0);
  const summary = groups.map(({ type, count }) => `${count} ${PIECE_NAMES[type]}${count === 1 ? "" : "s"}`).join(", ");
  return (
    <span className="vc-captured-row" role="group"
      aria-label={`${label}: ${pieces.length}${summary ? ` (${summary})` : ""}${edge > 0 ? `, material advantage ${edge}` : ""}`}>
      {groups.map(({ type, count }) => (
        <span key={type} className="vc-capture-group" aria-hidden="true" title={`${count} ${PIECE_NAMES[type]}${count === 1 ? "" : "s"}`}>
          <ChessPieceSvg type={type} color={color} styleId={styleId} className="vc-cap-icon" />
          {count > 1 && <span className="vc-capture-count">×{count}</span>}
        </span>
      ))}
      {edge > 0 && <span className="vc-mat-edge" aria-hidden="true">+{edge}</span>}
    </span>
  );
};

const moveKey = (move: Move) =>
  move.from + move.to + (move.promotion || "");

const describeMove = (move: Move) =>
  `${PIECE_NAMES[move.piece]} from ${move.from} to ${move.to}` +
  (move.promotion ? `, promote to ${PIECE_NAMES[move.promotion]}` : "");

// Restrict fuzzy correction to chess-shaped commands. Never execute a
// guessed correction automatically, even if only one legal move matches.
const spellingDistance = (a: string, b: string): number => {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(
        row[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    previous = row;
  }
  return previous[b.length];
};

const correctionVariants = (transcript: string): string[] => {
  const normalized = normalizeTranscript(transcript);
  const variants = new Set<string>([normalized]);

  // "E one" and "E seven" may be transcribed as "even".
  // Offer both as hypotheses; legal moves and confirmation decide.
  if (/\beven$/.test(normalized)) {
    variants.add(normalized.replace(/\beven$/, "e1"));
    variants.add(normalized.replace(/\beven$/, "e7"));
  }

  for (const variant of Array.from(variants)) {
    const match = variant.match(
      /^((?:(?:please|can you|could you|would you|i want to|move|play|my|the|our)\s+)*)([a-z]+)(\s+(?:(?:from|on|at|to|into|take|takes|capture|captures)\s+)?[a-h][1-8]\b.*)$/
    );
    if (!match) continue;
    const [, prefix, word, remainder] = match;
    if (Object.values(PIECE_NAMES).includes(word)) continue;
    for (const piece of Object.values(PIECE_NAMES)) {
      if (spellingDistance(word, piece) <= 1) {
        variants.add(prefix + piece + remainder);
      }
    }
  }
  variants.delete(normalized);
  return Array.from(variants);
};

const answerChoice = (text: string, choices: Move[], game: Chess): Move | undefined => {
  const command = normalizeTranscript(text);
  if (choices.length === 1 && /^(yes(\s+yes)*|correct|confirm|yes please)$/.test(command)) {
    return choices[0];
  }

  const option = command.match(/^(?:option|choice)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)$/);
  if (option) {
    const numbers: Record<string, number> = {
      one: 1, two: 2, three: 3, four: 4, five: 5,
      six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    };
    return choices[(numbers[option[1]] || Number(option[1])) - 1];
  }

  const square = command.match(/^(?:(from|to|on|the one on|the one from)\s+)?([a-h][1-8])$/);
  if (square) {
    const matches = choices.filter(m => {
      if (square[1] === "to") return m.to === square[2];
      if (square[1]) return m.from === square[2];
      return m.from === square[2] || m.to === square[2];
    });
    return matches.length === 1 ? matches[0] : undefined;
  }

  const promotion = command.match(/^(?:promote to\s+)?(queen|rook|bishop|knight)$/);
  if (promotion) {
    const matches = choices.filter(m =>
      m.promotion && PIECE_NAMES[m.promotion] === promotion[1]
    );
    return matches.length === 1 ? matches[0] : undefined;
  }

  const parsed = parseVoiceToMove(text, game);
  if (parsed.action === "move" && parsed.parsedMove) {
    const key = moveKey(parsed.parsedMove);
    return choices.find(m => moveKey(m) === key);
  }
  return undefined;
};

const formatPvLineToSan = (startFen: string, pv: string[], maxPlies = 5): string => {
  try {
    const temp = new Chess(startFen);
    const sanList: string[] = [];
    for (const uci of pv.slice(0, maxPlies)) {
      if (!uci || uci.length < 4) break;
      const mv = temp.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        ...(uci.length >= 5 ? { promotion: uci[4] } : {}),
      });
      if (!mv) break;
      sanList.push(mv.san);
    }
    return sanList.join(" ");
  } catch {
    return "";
  }
};

export type MoveRecord = {
  san: string;
  moveNumber: number;
};

interface GameProps {
  mode: GameMode;
  registerVoiceHandler: (handler: ((transcript: string, alternatives?: SpeechAlternative[]) => void) | null) => void;
}

const App: React.FC<GameProps> = ({ mode, registerVoiceHandler }) => {
  const modeConfig = GAME_MODES[mode];
  const { isAuthenticated, user, session, authBackend, syncNotice, syncLearning, syncMemory } = useAuth();
  const { prefs, effectiveTheme, updateAiMode, updateAppearance } = usePreferences();
  const [rightTab, setRightTab] = useState<"all" | "moves" | "coach" | "tools">("all");
  const [quickCustomizeOpen, setQuickCustomizeOpen] = useState(false);
  const webglSupport = useMemo(() => detectWebGLSupport(), []);
  const [webglFallbackMsg, setWebglFallbackMsg] = useState("");
  const [viewModeOverride, setViewModeOverride] = useState<"2d" | "3d" | null>(() => {
    try {
      const hash = window.location.hash || "";
      if (hash.includes("view=3d")) return "3d";
      if (hash.includes("view=2d")) return "2d";
    } catch {}
    return null;
  });
  const requestedViewMode: "2d" | "3d" = viewModeOverride ?? prefs.appearance.boardViewMode;
  const activeViewMode: "2d" | "3d" =
    requestedViewMode === "3d" && !webglSupport.supported ? "2d" : requestedViewMode;
  useEffect(() => {
    if (requestedViewMode === "3d" && !webglSupport.supported) {
      setWebglFallbackMsg(
        `3D graphics unavailable in this browser (${webglSupport.reason || "WebGL disabled"}) — using accessible 2D board automatically.`
      );
    }
  }, [requestedViewMode, webglSupport.supported, webglSupport.reason]);
  const reducedMotion =
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  const effectiveAnimations = prefs.appearance.animations && !reducedMotion;
  const setViewMode = (next: "2d" | "3d") => {
    if (next === "3d" && !webglSupport.supported) {
      setWebglFallbackMsg(
        `3D graphics unavailable in this browser (${webglSupport.reason || "WebGL disabled"}) — staying on accessible 2D board.`
      );
      return;
    }
    setWebglFallbackMsg("");
    setViewModeOverride(next);
    updateAppearance({ boardViewMode: next });
  };
  const [developerMode, setDeveloperMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("vocal-chess.developer-mode") === "true";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    const syncDevMode = () => {
      try {
        setDeveloperMode(window.localStorage.getItem("vocal-chess.developer-mode") === "true");
      } catch {
        setDeveloperMode(false);
      }
    };
    window.addEventListener("vocal-chess-dev-mode", syncDevMode);
    window.addEventListener("storage", syncDevMode);
    return () => {
      window.removeEventListener("vocal-chess-dev-mode", syncDevMode);
      window.removeEventListener("storage", syncDevMode);
    };
  }, []);
  const [fsMicActive, setFsMicActive] = useState(false);
  useEffect(() => {
    const onMicState = (e: Event) => {
      const detail = (e as CustomEvent<{ active?: boolean }>).detail;
      setFsMicActive(Boolean(detail?.active));
    };
    window.addEventListener("vocal-chess-mic-state", onMicState);
    return () => window.removeEventListener("vocal-chess-mic-state", onMicState);
  }, []);
  const toggleFullscreenMic = () => {
    window.dispatchEvent(new Event("vocal-chess-toggle-mic"));
  };
  const handsFreeMode = mode === "physically-disabled";
  const beginnerMode = mode === "beginner";
  const [difficulty, setDifficulty] = useState<Difficulty>("easy");
  const [hintsEnabled, setHintsEnabled] = useState(true);
  const [legalHighlights, setLegalHighlights] = useState(true);
  const [hint, setHint] = useState<{ fen: string; move: Move } | null>(null);
  const [coachMessages, setCoachMessages] = useState<CoachMessage[]>([]);
  const [coachFeedback, setCoachFeedback] = useState("");
  const accessibleMode = mode === "visually-impaired" || handsFreeMode;
  const navigate = useNavigate();
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const fullscreenToggleRef = useRef<HTMLButtonElement>(null);
  const fullscreenButtonRequested = useRef(false);
  const [fsShowHistory, setFsShowHistory] = useState(true);
  const lastAcceptedVoiceRef = useRef<{ key: string; fen: string; at: number } | null>(null);
  const [controlPrompt, setControlPrompt] = useState("");
  const pendingControl = useRef<{ action: Control; fen: string } | null>(null);
  const analysisTimerRef = useRef<number | undefined>(undefined);
  const [animations, setAnimations] = useState(true);
  const [announceMoves, setAnnounceMoves] = useState(true);
  const [assistanceText, setAssistanceText] = useState("");
  const [motionMove, setMotionMove] = useState<Move | null>(null);
  const motionTimer = useRef<number | undefined>(undefined);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    document.title = `${modeConfig.title} | Vocal Chess`;
    headingRef.current?.focus();
  }, [modeConfig.title]);

  const gameRef = useRef(new Chess());
  const [fen, setFen] = useState(gameRef.current.fen());
  const [moves, setMoves] = useState<MoveRecord[]>([]);
  const movesEndRef = useRef<HTMLDivElement>(null);
  const [pipelineResult, setPipelineResult] = useState<NLPResult | null>(null);
  const [ambiguousChoices, setAmbiguousChoices] = useState<Move[]>([]);
  const pendingChoiceRef = useRef<{
    fen: string;
    choices: Move[];
  } | null>(null);

  const clearClarification = () => {
    pendingChoiceRef.current = null;
    setAmbiguousChoices([]);
  };

  const [isAiMode, setIsAiMode] = useState<boolean>(false);
  const [playerColor, setPlayerColor] = useState<"w" | "b">("w");
  const [lastMoveSquares, setLastMoveSquares] = useState<{ from: string; to: string } | null>(null);
  const [animatingSquare, setAnimatingSquare] = useState<string | null>(null);

  const [showModal, setShowModal] = useState(true);
  const [pgnInput, setPgnInput] = useState("");
  const [pgnStatus, setPgnStatus] = useState("");
  const [pendingLeaveTarget, setPendingLeaveTarget] = useState<string | null>(null);
  const [pendingImportPgn, setPendingImportPgn] = useState<{ pgn: string; moveCount: number } | null>(null);
  const [pendingResetLearning, setPendingResetLearning] = useState(false);
  const [pendingPromotion, setPendingPromotion] = useState<{ from: string; to: string; color: "w" | "b" } | null>(null);
  const [learningProfile, setLearningProfile] = useState<LearningProfile>(() => loadLearningProfile());
  const [activeExercise, setActiveExercise] = useState<PracticeExercise | null>(null);

  const {
    backend: engineBackend,
    isThinking: isAiThinking,
    isAnalyzing,
    analysisProgress,
    analysis,
    liveEval,
    isLiveEvalBusy,
    engineError,
    getEngine,
    requestBestMove,
    requestLiveEval,
    cancelLiveEval,
    runGameAnalysis,
    cancelMove,
    cancelAnalysis,
    clearAnalysis,
  } = useChessEngine();

  const [liveEvalFen, setLiveEvalFen] = useState<string>("");

  const {
    isAgentBusy,
    intelligenceMode,
    providerStatus,
    setIntelligenceMode,
    cancelAgent,
    matchesAgentQuery,
    askAgent,
    clearAgentMemory,
  } = useChessAgents(getEngine, {
    initialMode: prefs.aiMode,
    onModeChange: updateAiMode,
    getAccessToken: () => (session?.mode === "supabase" ? session.accessToken : undefined),
    getMemoryFacts: () => (isAuthenticated ? summarizeMemoryForAgent(loadAccountMemory(user.id), 3) : []),
  });

  const buildAgentSnapshot = (): ChessStateSnapshot => ({
    fen: gameRef.current.fen(),
    history: gameRef.current.history({ verbose: true }),
    mode,
    playerColor,
    isAiMode,
    difficulty,
    hintsEnabled,
    paused: pausedRef.current,
    learningProfile,
  });

  const persistenceSettings = useMemo(
    () => ({
      isAiMode,
      playerColor,
      difficulty,
      animations,
      announceMoves,
      hintsEnabled,
      legalHighlights,
    }),
    [isAiMode, playerColor, difficulty, animations, announceMoves, hintsEnabled, legalHighlights]
  );

  const {
    savedRecord,
    dismissSavedRecord,
    discardSavedGame,
    exportPgnText,
    downloadPgn,
    parseImport,
  } = useGamePersistence(mode, gameRef.current, fen, persistenceSettings, moves.length > 0);

  const isAiTurn = (game: Chess) => isAiMode && game.turn() !== playerColor;
  const aiColorLabel = playerColor === "w" ? "Black" : "White";

  useEffect(() => () => window.clearTimeout(motionTimer.current), []);
  useEffect(() => {
    if (showModal && gameRef.current.isGameOver()) resultHeading.current?.focus();
  }, [fen, showModal]);

  const sayAssistance = (text: string) => {
    setAssistanceText(text);
    speak(text);
  };

  const announcesThisMove = (game: Chess) =>
    accessibleMode ? announceMoves : (game.isCheck() || game.isGameOver());

  useEffect(() => {
    const list = movesEndRef.current?.closest('.moves-list');
    if (list) {
      list.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
    }
  }, [moves]);

  // Cancel any queued computer move when the route is left.
  const aiTimerRef = useRef<number | undefined>(undefined);
  const liveEvalTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => {
    window.clearTimeout(aiTimerRef.current);
    window.clearTimeout(liveEvalTimerRef.current);
  }, []);

  // Debounced live Stockfish MultiPV evaluation for the eval gauge & candidate lines.
  // Never competes with computer moves, post-game analysis, paused games, or game-over positions.
  useEffect(() => {
    window.clearTimeout(liveEvalTimerRef.current);
    const game = gameRef.current;
    if (paused || isAnalyzing || isAiThinking || game.isGameOver() || (isAiMode && game.turn() !== playerColor)) {
      cancelLiveEval();
      return;
    }
    const targetFen = fen;
    let active = true;
    liveEvalTimerRef.current = window.setTimeout(() => {
      if (!active || pausedRef.current || gameRef.current.fen() !== targetFen) return;
      void requestLiveEval(targetFen).then((res) => {
        if (active && res && gameRef.current.fen() === targetFen) {
          setLiveEvalFen(targetFen);
        }
      });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(liveEvalTimerRef.current);
      cancelLiveEval();
    };
  }, [fen, paused, isAnalyzing, isAiThinking, isAiMode, playerColor, requestLiveEval, cancelLiveEval]);

  // Run AI move off the main thread via Web Worker engine manager; cancel on change/pause.
  useEffect(() => {
    const game = gameRef.current;
    if (!isAiMode || paused || game.isGameOver() || game.turn() === playerColor) {
      cancelMove();
      return;
    }
    const expectedFen = game.fen();
    const moveDifficulty: Difficulty = beginnerMode ? difficulty : "medium";
    let active = true;

    aiTimerRef.current = window.setTimeout(() => {
      if (!active || pausedRef.current || gameRef.current !== game || game.fen() !== expectedFen) {
        return;
      }
      void requestBestMove(expectedFen, moveDifficulty).then((result) => {
        if (!active || !result?.bestMove) return;
        if (pausedRef.current || gameRef.current !== game || game.fen() !== expectedFen) return;
        const from = result.bestMove.slice(0, 2);
        const to = result.bestMove.slice(2, 4);
        const promotion = result.bestMove.length >= 5 ? result.bestMove[4] : "q";
        try {
          const move = game.move({ from, to, promotion });
          if (move) {
            safeUpdateGame(from, to);
            if (!accessibleMode && !announcesThisMove(game)) {
              speak(
                formatMoveForSpeech(move, {
                  actor: "computer",
                  verbosity: prefs.narration.verbosity,
                  inCheck: game.isCheck(),
                  isCheckmate: game.isCheckmate(),
                  isStalemate: game.isStalemate(),
                  isDraw: game.isDraw(),
                }),
                {
                  category: game.isCheckmate() || game.isDraw() ? "gameResult" : game.isCheck() ? "check" : move.captured ? "capture" : "move",
                  priority: game.isCheck() || game.isGameOver() ? "critical" : "normal",
                }
              );
            }
          }
        } catch (error) {
          console.error("AI move error:", error);
        }
      });
    }, 100);

    return () => {
      active = false;
      window.clearTimeout(aiTimerRef.current);
      cancelMove();
    };
  }, [fen, isAiMode, playerColor, paused, difficulty, beginnerMode, requestBestMove, cancelMove]);

  const playSoundForMove = (game: InstanceType<typeof Chess>) => {
    if (!prefs.appearance.soundEffects) return;
    if (game.isGameOver()) {
      playGameOverSound();
    } else if (game.isCheck()) {
      playCheckSound();
    } else {
      // check last move for capture
      const hist = game.history({ verbose: true });
      const last = hist[hist.length - 1];
      if (last?.captured) {
        playCaptureSound();
      } else {
        playMoveSound();
      }
    }
  };

  const safeUpdateGame = (from?: string, to?: string) => {
    const game = gameRef.current;
    clearClarification();
    setHint(null);
    setFen(game.fen());
    const history = game.history({ verbose: true });
    const formatted: MoveRecord[] = history.map((m, i) => ({
      san: m.san,
      moveNumber: Math.floor(i / 2) + 1,
    }));
    setMoves(formatted);

    // Trigger exactly one animation and announcement for a committed move.
    window.clearTimeout(motionTimer.current);
    const last = history[history.length - 1];
    setMotionMove(null);
    setAnimatingSquare(null);
    setLastMoveSquares(last ? { from: last.from, to: last.to } : null);
    if (from && to && last && last.from === from && last.to === to) {
      setMotionMove(last);
      setAnimatingSquare(to);
      motionTimer.current = window.setTimeout(() => {
        setAnimatingSquare(null);
        setMotionMove(null);
      }, 520);
      playSoundForMove(game);
      if (beginnerMode && (!isAiMode || last.color === "w")) {
        setCoachFeedback(explainMove(game, last));
      }
      if (announcesThisMove(game)) {
        const actor = isAiMode ? (last.color === playerColor ? "you" : "computer") : last.color === "w" ? "white" : "black";
        const narration = formatMoveForSpeech(last, {
          actor,
          verbosity: prefs.narration.verbosity,
          inCheck: game.isCheck(),
          isCheckmate: game.isCheckmate(),
          isStalemate: game.isStalemate(),
          isDraw: game.isDraw(),
        });
        const cat = game.isGameOver() ? "gameResult" : game.isCheck() ? "check" : last.captured ? "capture" : "move";
        if (accessibleMode) {
          setAssistanceText(narration);
          speak(narration, { category: cat, priority: game.isCheck() || game.isGameOver() ? "critical" : "normal" });
        } else {
          speak(narration, { category: cat, priority: game.isCheck() || game.isGameOver() ? "critical" : "normal" });
        }
      }
    } else if (accessibleMode && announceMoves) {
      sayAssistance(positionStatus(game));
    }
  };

  const handleSquareClick = (from: string, to: string) => {
    if (pausedRef.current || pendingControl.current || isAiTurn(gameRef.current)) return;
    const game = gameRef.current;
    const legalMatches = game
      .moves({ verbose: true })
      .filter((m) => m.from === from && m.to === to);
    if (legalMatches.length === 0) {
      playIllegalMoveSound();
      return;
    }
    if (legalMatches.some((m) => Boolean(m.promotion))) {
      setPendingPromotion({ from, to, color: game.turn() });
      return;
    }
    try {
      const move = game.move({ from, to });
      if (move) {
        safeUpdateGame(from, to);
      } else {
        playIllegalMoveSound();
      }
    } catch {
      playIllegalMoveSound();
    }
  };

  const handleSelectPromotion = (piece: PromotionPiece) => {
    const pending = pendingPromotion;
    setPendingPromotion(null);
    if (!pending || pausedRef.current || pendingControl.current || isAiTurn(gameRef.current)) return;
    try {
      const move = gameRef.current.move({
        from: pending.from,
        to: pending.to,
        promotion: piece,
      });
      if (move) {
        safeUpdateGame(pending.from, pending.to);
      } else {
        playIllegalMoveSound();
      }
    } catch {
      playIllegalMoveSound();
    }
  };

  const applyVoiceMove = (candidate: Move, result: NLPResult): boolean => {
    const game = gameRef.current;
    // Revalidate immediately before changing the game.
    const current = game.moves({ verbose: true }).find(
      move => moveKey(move) === moveKey(candidate)
    );
    if (!current || pausedRef.current || pendingControl.current || isAiTurn(game)) {
      playIllegalMoveSound();
      clearClarification();
      speak("That move is no longer available.");
      setPipelineResult({
        ...result, action: "error", parsedMove: undefined,
        ambiguousMoves: undefined,
        errorReason: "Move no longer available.",
        interpretationFeedback: "Move no longer available.",
        parsedStr: "Failed to parse",
      });
      return false;
    }
    const moved = game.move({
      from: current.from,
      to: current.to,
      ...(current.promotion ? { promotion: current.promotion } : {}),
    });
    safeUpdateGame(moved.from, moved.to);
    setPipelineResult({
      ...result,
      action: "move",
      parsedMove: moved,
      ambiguousMoves: undefined,
      errorReason: undefined,
      parsedStr: `${moved.from} → ${moved.to}`,
      interpretationFeedback: `${describeMove(moved)} (${moved.san}).`,
    });
    return true;
  };

  const requestClarification = (result: NLPResult, choices: Move[]) => {
    pendingChoiceRef.current = {
      fen: gameRef.current.fen(),
      choices,
    };
    setAmbiguousChoices(choices);
    const feedback = choices.length === 1
      ? `Did you mean ${describeMove(choices[0])}? Say yes or cancel.`
      : choices.length <= 3
        ? choices.map((move, i) => `Option ${i + 1}, ${describeMove(move)}.`).join(" ") +
        " Say the option number, starting square, or full move. Say cancel to try again."
        : "Several moves are possible. Say the exact starting and destination squares, or cancel.";
    setPipelineResult({
      ...result, action: "ambiguous", parsedMove: undefined,
      errorReason: undefined, ambiguousMoves: choices,
      interpretationFeedback: feedback,
      parsedStr: `Needs confirmation (${choices.length} options)`,
    });
    speak(feedback);
  };

  const executeClarification = (move: Move) => {
    const pending = pendingChoiceRef.current;
    if (!pending || pending.fen !== gameRef.current.fen() ||
      !pending.choices.some(m => moveKey(m) === moveKey(move))) {
      clearClarification();
      speak("The position changed. Please say your move again.");
      return;
    }
    const result: NLPResult = pipelineResult ?? {
      rawTranscript: "", normalizedCommand: "", action: "move",
      parsedStr: move.san, interpretationFeedback: "",
    };
    try {
      if (applyVoiceMove(move, result) && !accessibleMode && !announcesThisMove(gameRef.current)) speak(describeMove(move));
    } catch (error) {
      console.error("Clarification error:", error);
      clearClarification();
      playIllegalMoveSound();
    }
  };

  const updateHints = (enabled: boolean) => {
    setHintsEnabled(enabled);
    if (!enabled) setHint(null);
  };

  const askCoach = (text: string, voice = false) => {
    const command = parseCoach(text);
    const game = gameRef.current;

    // Route contextual follow-ups, threats, evaluations, piece inspection,
    // and previous-move questions through the deterministic agent orchestrator.
    if (!command || command.kind === "last" || command.kind === "hint") {
      const snapshot = buildAgentSnapshot();
      const shouldUseOrchestrator =
        matchesAgentQuery(text, snapshot) ||
        command?.kind === "last" ||
        (command?.kind === "hint" && hintsEnabled && !game.isGameOver() && !pausedRef.current && !isAiTurn(game));

      if (shouldUseOrchestrator) {
        const requestedFen = game.fen();
        void askAgent(text, snapshot, buildAgentSnapshot).then((response) => {
          if (response.cancelled) return;
          // Highlight suggested move only if position is still current.
          if (
            !response.stale &&
            gameRef.current.fen() === requestedFen &&
            response.data &&
            typeof response.data === "object" &&
            "evalResult" in (response.data as Record<string, unknown>)
          ) {
            const evalRes = (response.data as { evalResult?: { bestMove?: string | null } }).evalResult;
            const uci = evalRes?.bestMove;
            if (uci && uci.length >= 4 && hintsEnabled) {
              const matched = gameRef.current
                .moves({ verbose: true })
                .find((m) => m.from + m.to + (m.promotion || "") === uci || m.from + m.to === uci.slice(0, 4));
              if (matched) setHint({ fen: requestedFen, move: matched });
            }
          }
          const tag =
            response.provenance === "model-grounded"
              ? ` [AI guidance (${response.modelId || "Groq"}) · checked vs board facts]`
              : intelligenceMode === "hybrid" && response.fallbackReason
                ? ` [Offline fallback: ${response.fallbackReason}]`
                : "";
          const factsLine =
            response.provenance === "model-grounded" && response.verifiedFactsSummary
              ? `\nVerified board facts (chess.js): ${response.verifiedFactsSummary}`
              : "";
          const answer = `${response.text}${factsLine}${tag}`;
          setCoachMessages((previous) => [...previous.slice(-19), { question: text, answer }]);
          if (voice) sayAssistance(response.spokenText || response.text);
        });
        return;
      }
    }

    let answer: string;
    if (!command) {
      const lastSan = game.history().slice(-1)[0];
      const turnColor = game.turn() === "w" ? "White" : "Black";
      const softPrompts = lastSan
        ? [
            `I didn't quite catch that. Would you like me to explain ${lastSan}, check for threats, or suggest a move?`,
            `Not sure I understood that one. Try asking "explain last", "what about my knight?", or "any threats?"`,
          ]
        : [
            `I didn't catch that chess question. It's ${turnColor} to move — try asking for a hint or opening tip.`,
            `Not sure about that one. Ask "chess rules", "opening tips", or say your first move like "e4".`,
          ];
      answer = softPrompts[coachMessages.length % softPrompts.length];
    } else if (command.kind === "hint") {
      if (!hintsEnabled) answer = "Suggested moves are off. Enable hints first.";
      else if (game.isGameOver()) answer = "The game is over. Start a new game to get a move hint.";
      else if (pausedRef.current) answer = "Resume the game before asking for a move hint.";
      else if (isAiTurn(game)) answer = `Wait for ${aiColorLabel} to finish its computer move.`;
      else {
        const suggestion = suggestMove(game);
        if (suggestion) {
          setHint({ fen: game.fen(), move: suggestion.move });
          answer = suggestion.text;
        } else answer = "No legal suggestion is available.";
      }
    } else if (command.kind === "hide") {
      setHint(null);
      answer = "Hint highlight cleared.";
    } else if (command.kind === "hints") {
      updateHints(command.enabled);
      answer = command.enabled ? "Suggested moves enabled." : "Suggested moves disabled.";
    } else if (command.kind === "difficulty") {
      setDifficulty(command.difficulty);
      answer = "Computer difficulty set to " + command.difficulty + ". It applies when the computer opponent is enabled.";
    } else answer = lesson(command);
    setCoachMessages(previous => [...previous.slice(-19), { question: text, answer }]);
    if (voice) sayAssistance(answer);
  };

  const handleVoiceTranscript = (
    transcript: string,
    alternatives: SpeechAlternative[] = []
  ) => {
    try {
      const game = gameRef.current;
      if (handleControl(transcript)) return;

      // Separate conversational greetings/wake words/off-topic speech from chess move parsing
      // so background chatter like "hey Google" never triggers illegal-move errors or buzzers.
      if (
        /^(?:hey google|ok google|okay google|hey siri|hi siri|alexa|hey alexa|cortana|hello|hi|hey|good (?:morning|afternoon|evening)|thanks|thank you)\b/i.test(
          transcript.trim()
        ) &&
        !/\b(?:pawn|knight|horse|bishop|rook|queen|king|castle|[a-h][1-8])\b/i.test(transcript)
      ) {
        askCoach(transcript, true);
        return;
      }
      if (matchesAgentQuery(transcript, buildAgentSnapshot())) {
        askCoach(transcript, true);
        return;
      }
      if (beginnerMode && parseCoach(transcript)) {
        askCoach(transcript, true);
        return;
      }
      if (beginnerMode && /^(?:explain|teach me|give me|suggest|what should|how to|how do i)\b/i.test(transcript.trim())) {
        askCoach(transcript, true);
        return;
      }
      // Handle strict read-only questions before the move parser.
      // Never change the board or accept a guessed alternative as an action.
      const query = parseAssistance(transcript);
      if (query) {
        sayAssistance(answerAssistance(game, query, isAiMode ? playerColor : game.turn()));
        return;
      }
      {
        // A possibly misrecognized question must not become a move.
        if (/^(describe|read square|read rank|what is (on|at)|where is|legal moves|possible moves|whose turn|how many)\b/i.test(transcript.trim())) {
          sayAssistance("Please repeat the question, or say help.");
          return;
        }
      }
      const primary = parseVoiceToMove(transcript, game);

      // Never promote a low-ranked alternative to a global command.
      if (primary.action === "global_command") {
        clearClarification();
        setPipelineResult(primary);
        if (primary.globalCommand === "newgame") {
          requestControlConfirmation("restart");
        } else if (primary.globalCommand === "undo") {
          requestControlConfirmation("undo");
        }
        else if (primary.globalCommand === "history") handleReadHistory();
        return;
      }

      if (pausedRef.current) {
        sayAssistance("Game paused. Say resume game.");
        return;
      }

      if (isAiTurn(game) && !game.isGameOver()) {
        return;
      }

      const pending = pendingChoiceRef.current;
      const answer = normalizeTranscript(transcript);
      // Duplicate final-transcript guard: prevent stuttered or repeated recognition from double-moving
      const nowMs = Date.now();
      const prevVoice = lastAcceptedVoiceRef.current;
      if (prevVoice && prevVoice.key === answer && prevVoice.fen === game.fen() && nowMs - prevVoice.at < 1400) {
        return;
      }

      if (pending && pending.fen !== game.fen()) clearClarification();
      else if (pending) {
        if (/^(cancel|cancel move|no|never mind)$/.test(answer) || isNaturalCancelMove(transcript)) {
          clearClarification();
          setPipelineResult(null);
          speak("Move cancelled. Say your next move.");
          return;
        }
        const chosen = answerChoice(transcript, pending.choices, game);
        if (chosen) {
          // A clarification is a new explicit confirmation, not a new guess.
          if (applyVoiceMove(chosen, primary)) {
            lastAcceptedVoiceRef.current = { key: answer, fen: game.fen(), at: nowMs };
            if (!accessibleMode && !announcesThisMove(game)) speak(describeMove(chosen));
          }
          return;
        }
        requestClarification(primary, pending.choices);
        return;
      }

      // Natural cancellation phrase outside pending clarification requests safe confirmed undo
      if (isNaturalCancelMove(transcript)) {
        if (game.history().length > 0) {
          requestControlConfirmation("undo");
        } else {
          sayAssistance("There is no move to cancel or undo yet.");
        }
        return;
      }

      const texts = Array.from(new Set([
        transcript,
        ...alternatives.map(value => value.transcript),
      ].map(text => text.trim()).filter(Boolean)));

      const candidates = new Map<string, Move>();
      const collect = (result: NLPResult) => {
        if (result.action === "move" && result.parsedMove) {
          candidates.set(moveKey(result.parsedMove), result.parsedMove);
        } else if (result.action === "ambiguous") {
          for (const move of result.ambiguousMoves || []) {
            candidates.set(moveKey(move), move);
          }
        }
      };

      // Parse all original speech alternatives against the SAME position.
      for (const text of texts) {
        if (parseControl(text) || parseAssistance(text) || (beginnerMode && parseCoach(text))) continue;
        collect(parseVoiceToMove(text, game));
      }

      // Do not invent coordinates. Try bounded pronunciation hypotheses
      // only when no original transcript matched a legal move.
      if (candidates.size === 0) {
        for (const text of texts) {
          if (parseControl(text) || parseAssistance(text) || (beginnerMode && parseCoach(text))) continue;
          for (const corrected of correctionVariants(text)) {
            collect(parseVoiceToMove(corrected, game));
          }
        }
      }
      
      // If no exact move was recognized, consider
      // a spoken destination square as a suggestion.
      if (candidates.size === 0) {
        for (const text of texts) {
          const square = normalizeTranscript(text);

          if (/^[a-h][1-8]$/.test(square)) {
            const possibleMoves = game
              .moves({ verbose: true })
              .filter(move => move.to === square);

            for (const move of possibleMoves) {
              candidates.set(moveKey(move), move);
            }
          }
        }
      }


      // Spatial / relational natural-language move resolution (e.g. "move the knight next to my king")
      if (candidates.size === 0) {
        const relational = resolveRelationalMove(transcript, game);
        if (relational && relational.kind === "single") {
          const mv = relational.moves[0];
          const relResult: NLPResult = {
            ...primary,
            action: "move",
            parsedMove: mv,
            parsedStr: `${mv.from} → ${mv.to}`,
            interpretationFeedback: relational.description,
          };
          if (applyVoiceMove(mv, relResult)) {
            lastAcceptedVoiceRef.current = { key: normalizeTranscript(transcript), fen: game.fen(), at: Date.now() };
          }
          return;
        }
        if (relational && relational.kind === "ambiguous") {
          requestClarification(primary, relational.moves);
          return;
        }
        if (relational && relational.kind === "none") {
          sayAssistance(relational.description);
          return;
        }
      }

      const choices = Array.from(candidates.values());
      const primaryMove = primary.action === "move" ? primary.parsedMove : undefined;

      if (choices.length === 1 && primaryMove &&
        moveKey(primaryMove) === moveKey(choices[0])) {
        // All legal interpretations agree with the primary transcript.
        if (applyVoiceMove(choices[0], primary)) {
          lastAcceptedVoiceRef.current = { key: normalizeTranscript(transcript), fen: game.fen(), at: Date.now() };
        }
      } else if (choices.length > 0) {
        // Alternative-only or conflicting interpretations require consent.
        requestClarification(primary, choices);
      } else {
        // Gentle, non-repetitive recovery — do not buzz harshly on unclear speech.
        const looksLikeMoveAttempt =
          /\b(?:pawn|knight|horse|bishop|rook|queen|king|castle|takes|capture|[a-h][1-8])\b/i.test(
            transcript
          );
        if (looksLikeMoveAttempt) {
          setPipelineResult(primary);
          playIllegalMoveSound();
          sayAssistance("I couldn't match a legal move from that. Try saying the piece and square, like knight to f3.");
        } else {
          sayAssistance("Didn't catch a chess command there. Say a move or ask \"explain last\" when ready.");
        }
      }
    } catch (error) {
      console.error("Voice command error:", error);
      playIllegalMoveSound();
    }
  };

  const clearControl = () => {
    pendingControl.current = null;
    setControlPrompt("");
  };

  const setGamePaused = (value: boolean) => {
    if (gameRef.current.isGameOver()) {
      sayAssistance(positionStatus(gameRef.current));
      return;
    }
    clearControl();
    pausedRef.current = value;
    if (value) {
      window.clearTimeout(aiTimerRef.current);
      cancelMove();
      clearClarification();
    }
    setPaused(value);
    sayAssistance(value ? "Game paused. Say resume game when ready." : "Game resumed. " + positionStatus(gameRef.current));
  };

  const setOpponent = (computer: boolean) => {
    clearControl();
    if (!computer) {
      window.clearTimeout(aiTimerRef.current);
      cancelMove();
    }
    clearClarification();
    setIsAiMode(computer);
    sayAssistance(
      computer
        ? `Computer opponent enabled. You play ${playerColor === "w" ? "White" : "Black"}.`
        : "Two player mode enabled."
    );
  };

  const changePlayerColor = (nextColor: "w" | "b") => {
    window.clearTimeout(aiTimerRef.current);
    cancelMove();
    clearClarification();
    setPlayerColor(nextColor);
    sayAssistance(
      `You are now playing as ${nextColor === "w" ? "White" : "Black"}.`
    );
  };

  const requestControlConfirmation = (action: Control) => {
    if (action === "undo" && !gameRef.current.history().length) {
      sayAssistance("No move to undo.");
      return;
    }
    if ((action === "home" || action === "modes") && !gameRef.current.history().length) {
      executeControl(action);
      return;
    }
    clearClarification();
    pendingControl.current = { action, fen: gameRef.current.fen() };
    const prompt = action === "restart" ? "Start a new game and clear the current game?"
      : action === "undo" ? "Undo your last move?"
      : "Leave the current game? Your moves will be cleared.";
    setControlPrompt(prompt + " Say yes or cancel.");
    sayAssistance(prompt + " Say yes or cancel.");
  };

  const confirmControl = (accepted: boolean) => {
    const pending = pendingControl.current;
    if (!pending) return;
    clearControl();
    if (!accepted) { sayAssistance("Command cancelled."); return; }
    if (pending.fen !== gameRef.current.fen()) {
      sayAssistance("The position changed. Please say the command again.");
      return;
    }
    executeControl(pending.action);
  };

  const executeControl = (action: Control) => {
    const game = gameRef.current;
    switch (action) {
      case "computer": setOpponent(true); return;
      case "friend": setOpponent(false); return;
      case "play-white": changePlayerColor("w"); return;
      case "play-black": changePlayerColor("b"); return;
      case "pause": setGamePaused(true); return;
      case "resume": setGamePaused(false); return;
      case "restart":
        handleNewGame();
        if (!accessibleMode || !announceMoves) sayAssistance("New game. White to move.");
        return;
      case "undo":
        handleUndo();
        if (!accessibleMode || !announceMoves) sayAssistance("Move undone. " + positionStatus(gameRef.current));
        return;
      case "home":
        speak("Returning to the home page.");
        navigate("/");
        return;
      case "modes":
        speak("Choose visually impaired, physically disabled, beginner, or normal mode.");
        navigate("/modes");
        return;
      case "fullscreen":
      case "exit-fullscreen":
        void changeFullscreen(action === "fullscreen", true);
        return;
      case "analyze":
        if (!game.isGameOver()) { sayAssistance("Complete the game before analyzing it."); return; }
        setShowModal(true);
        if (analysis) {
          sayAssistance(
            `Analysis complete. White average centipawn loss ${analysis.whiteAcpl ?? "not available"}. Black average centipawn loss ${analysis.blackAcpl ?? "not available"}.`
          );
        } else if (!isAnalyzing) {
          sayAssistance("Analyzing the completed game.");
          void runAnalysis(true);
        }
        return;
      case "back-board":
        if (game.isGameOver()) closeResult();
        sayAssistance("Back to the board. " + positionStatus(game));
        return;
      case "help":
        sayAssistance(mode === "visually-impaired"
          ? answerAssistance(game, { kind: "help" }, isAiMode ? playerColor : game.turn()) +
            " Say pause, resume, play computer, play as white, play as black, change mode, or home for game controls."
          : CONTROL_HELP + (beginnerMode ? " " + COACH_HELP : ""));
        return;
      case "animations-on":
      case "animations-off":
        setAnimations(action === "animations-on");
        sayAssistance(action === "animations-on" ? "Animations enabled." : "Animations disabled.");
        return;
    }
  };

  const handleControl = (transcript: string): boolean => {
    // Confirm destructive actions only on a new, explicit primary recognition.
    if (pendingControl.current) {
      const answer = confirmation(transcript);
      if (answer) confirmControl(answer === "yes");
      else sayAssistance("Please say yes or cancel.");
      return true;
    }
    const action = parseControl(transcript);
    if (!action) return false;
    if (action === "restart" || action === "undo" || action === "home" || action === "modes") {
      requestControlConfirmation(action);
    } else {
      executeControl(action);
    }
    return true;
  };

  const runAnalysis = async (fromVoice = false) => {
    window.clearTimeout(analysisTimerRef.current);
    const history = gameRef.current.history({ verbose: true });
    const result = await runGameAnalysis(history, 2);
    if (!result || result.cancelled) return;
    if (learningProfile.enabled) {
      const playerFirst = history.find((m) => m.color === playerColor)?.san;
      const mistakePositions = result.moves
        .filter(
          (m) =>
            m.color === playerColor &&
            m.bestMoveSan &&
            (m.classification === "blunder" || m.classification === "mistake")
        )
        .slice(0, 3)
        .map((m) => {
          const temp = new Chess();
          for (let i = 0; i < m.ply - 1; i++) {
            const hm = history[i];
            temp.move({ from: hm.from, to: hm.to, ...(hm.promotion ? { promotion: hm.promotion } : {}) });
          }
          return {
            beforeFen: temp.fen(),
            playedSan: m.san,
            bestMoveSan: m.bestMoveSan!,
            centipawnLoss: m.centipawnLoss,
            classification: m.classification as "blunder" | "mistake",
            weaknessTag: m.classification,
          };
        });
      const updated = recordGamePlayed(learningProfile, {
        mode,
        difficulty,
        playerFirstMoveSan: playerFirst,
        analysis: result,
        playerColor,
        mistakePositions,
      });
      setLearningProfile(updated);
      saveLearningProfile(updated);
      if (isAuthenticated) {
        const entry = {
          topic: "Game Analysis",
          summary: `Analyzed ${mode} game (${result.whiteCounts.blunder + result.blackCounts.blunder} total blunder(s), ${playerFirst ? `opening ${playerFirst}` : "custom opening"}).`,
          sourceKind: "game_analysis" as const,
        };
        recordAccountMemory(user.id, entry);
        void syncLearning(updated);
        void syncMemory(entry);
      }
      recordTelemetryEvent("game_started", "info", `Game analyzed (${mode})`);
    }
    if (fromVoice || accessibleMode) {
      sayAssistance(
        `Analysis complete using ${ENGINE_BACKEND_LABELS[result.engineBackend]}. ` +
          `White average centipawn loss ${result.whiteAcpl ?? "n/a"}, blunders ${result.whiteCounts.blunder}. ` +
          `Black average centipawn loss ${result.blackAcpl ?? "n/a"}, blunders ${result.blackCounts.blunder}.`
      );
    }
  };

  const loadPgnIntoGame = (pgnText: string, messagePrefix = "Loaded game") => {
    const parsed = parseImport(pgnText);
    if (!parsed.ok || !parsed.pgn) {
      setPgnStatus(parsed.error || "Invalid PGN.");
      return false;
    }
    window.clearTimeout(aiTimerRef.current);
    cancelMove();
    clearAnalysis();
    clearAgentMemory();
    clearControl();
    clearClarification();
    pausedRef.current = false;
    setPaused(false);
    setHint(null);
    setCoachFeedback("");
    setCoachMessages([]);
    setPipelineResult(null);
    setPendingPromotion(null);
    setShowModal(true);

    const next = new Chess();
    next.loadPgn(parsed.pgn, { strict: false });
    gameRef.current = next;
    safeUpdateGame();
    setPgnInput("");
    setPgnStatus(`${messagePrefix} (${parsed.moveCount ?? 0} moves).`);
    return true;
  };

  const handleRestoreSaved = (record: SavedGameRecord) => {
    setIsAiMode(record.settings.isAiMode);
    setPlayerColor(record.settings.playerColor);
    setDifficulty(record.settings.difficulty);
    setAnimations(record.settings.animations);
    setAnnounceMoves(record.settings.announceMoves);
    setHintsEnabled(record.settings.hintsEnabled);
    setLegalHighlights(record.settings.legalHighlights);
    if (loadPgnIntoGame(record.pgn, "Restored saved game")) {
      dismissSavedRecord();
    }
  };

  const handleImportSubmit = () => {
    const parsed = parseImport(pgnInput);
    if (!parsed.ok || !parsed.pgn) {
      setPgnStatus(parsed.error || "Invalid PGN.");
      return;
    }
    if (moves.length > 0) {
      setPendingImportPgn({ pgn: parsed.pgn, moveCount: parsed.moveCount ?? 0 });
      return;
    }
    loadPgnIntoGame(parsed.pgn, "Imported PGN");
  };

  const handleCopyPgn = async () => {
    const pgn = exportPgnText();
    try {
      await navigator.clipboard.writeText(pgn);
      setPgnStatus("PGN copied to clipboard.");
    } catch {
      setPgnStatus("Clipboard unavailable. Use Download PGN instead.");
    }
  };

  const handleNewGame = () => {
    window.clearTimeout(aiTimerRef.current);
    window.clearTimeout(analysisTimerRef.current);
    cancelMove();
    clearAnalysis();
    clearAgentMemory();
    clearControl();
    discardSavedGame();
    pausedRef.current = false;
    setPaused(false);
    setAssistanceText("");
    setCoachFeedback("");
    setCoachMessages([]);
    setPgnStatus("");
    setHint(null);
    setShowModal(true);
    setPipelineResult(null);
    setAmbiguousChoices([]);
    setPendingPromotion(null);
    gameRef.current = new Chess();
    safeUpdateGame();
  };

  const handleReadHistory = () => {
    const history = gameRef.current.history({ verbose: true });
    if (history.length === 0) {
      speak("No moves have been played yet.");
      return;
    }
    const recentMoves = history.slice(-5);
    const movesText = recentMoves.map((m) => {
      // Add a slight pause for speech synthesis readability
      return `${m.color === 'w' ? 'White' : 'Black'} played ${m.san}.`;
    }).join(" ");
    const text = `The last ${recentMoves.length} moves were: ${movesText}`;
    speak(text);
  };

  const handleUndo = () => {
    window.clearTimeout(aiTimerRef.current);
    cancelMove();
    clearControl();
    window.clearTimeout(analysisTimerRef.current);
    clearAnalysis();
    const history = gameRef.current.history({ verbose: true });
    if (!history.length) return;
    const last = history[history.length - 1];
    gameRef.current.undo();
    // In computer mode, undo the AI reply together with the player's move.
    if (isAiMode && last.color !== playerColor && gameRef.current.history().length) {
      gameRef.current.undo();
    }
    setCoachFeedback("");
    setCoachMessages([]);
    setHint(null);
    setShowModal(true);
    safeUpdateGame();
  };

  useEffect(() => {
    const syncFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", syncFs);
    return () => document.removeEventListener("fullscreenchange", syncFs);
  }, []);

  const changeFullscreen = async (enter: boolean, voice = false) => {
    // Always activate distraction-free viewport fullscreen even if native Fullscreen API is blocked (e.g. iOS Safari)
    setIsFullscreen(enter);
    try {
      if (enter && !document.fullscreenElement) await document.documentElement.requestFullscreen?.();
      if (!enter && document.fullscreenElement) await document.exitFullscreen?.();
      if (voice) sayAssistance(enter ? "Fullscreen enabled." : "Fullscreen closed.");
    } catch {
      if (voice) sayAssistance(enter ? "Distraction-free fullscreen view enabled." : "Exited fullscreen view.");
    }
  };
  const toggleFullscreen = () => {
    fullscreenButtonRequested.current = true;
    void changeFullscreen(!isFullscreen);
  };
  useEffect(() => {
    if (fullscreenButtonRequested.current) {
      fullscreenButtonRequested.current = false;
      fullscreenToggleRef.current?.focus();
    }
  }, [isFullscreen]);

  const confirmLeaveGame = (target: string) => (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (moves.length > 0 && !gameRef.current.isGameOver()) {
      event.preventDefault();
      setPendingLeaveTarget(target);
    }
  };

  const game = gameRef.current;
  const isGameOver = game.isGameOver();
  let gameStatus = "";
  let winner = "";

  if (game.isCheckmate()) {
    const winnerColor = game.turn() === "w" ? "Black" : "White";
    gameStatus = `Checkmate — ${winnerColor} wins`;
    winner = winnerColor;
  } else if (game.isStalemate()) {
    gameStatus = "Stalemate — Draw";
  } else if (game.isDraw()) {
    gameStatus = "Draw";
  } else if (game.isCheck()) {
    gameStatus = `${game.turn() === "w" ? "White" : "Black"} is in check`;
  } else {
    gameStatus = `${game.turn() === "w" ? "White" : "Black"} to move`;
  }

  const checkedSquare = game.isCheck()
    ? game.board().flat().find(piece => piece?.type === "k" && piece.color === game.turn())?.square ?? null
    : null;
  const closeResult = () => {
    setShowModal(false);
    headingRef.current?.focus();
  };

  // Real captured pieces & material balance derived directly from game history (zero invented data).
  const materialValues: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
  const verboseHist = game.history({ verbose: true });
  const capturedByWhite = verboseHist.filter((m) => m.color === "w" && m.captured).map((m) => m.captured!);
  const capturedByBlack = verboseHist.filter((m) => m.color === "b" && m.captured).map((m) => m.captured!);
  const matWhite = capturedByWhite.reduce((s, p) => s + (materialValues[p] || 0), 0);
  const matBlack = capturedByBlack.reduce((s, p) => s + (materialValues[p] || 0), 0);
  const matDiff = matWhite - matBlack;
  const opponentColor: "w" | "b" = playerColor === "w" ? "b" : "w";
  const opponentCaptured = opponentColor === "w" ? capturedByWhite : capturedByBlack;
  const playerCaptured = playerColor === "w" ? capturedByWhite : capturedByBlack;
  const opponentEdge = opponentColor === "w" ? matDiff : -matDiff;
  const playerEdge = playerColor === "w" ? matDiff : -matDiff;

  // Real live engine evaluation & MultiPV candidate lines — strictly bound to the current FEN.
  const currentLiveEval = liveEvalFen === fen && liveEval ? liveEval : null;
  const evalScoreWhite = currentLiveEval?.score ?? null;
  const evalPct = scoreToWhiteEvalPercent(evalScoreWhite);
  const evalLabel = isGameOver
    ? (game.isCheckmate() ? (game.turn() === "w" ? "0-1" : "1-0") : "½-½")
    : evalScoreWhite
      ? formatEngineScore(evalScoreWhite)
      : (isLiveEvalBusy ? "..." : "—");
  const liveCandidateRows = useMemo(() => {
    if (!currentLiveEval || isGameOver) return [];
    const rawLines = currentLiveEval.candidates && currentLiveEval.candidates.length > 0
      ? currentLiveEval.candidates
      : currentLiveEval.bestMove
        ? [{
            multipv: 1,
            bestMove: currentLiveEval.bestMove,
            score: currentLiveEval.score,
            depth: currentLiveEval.depth,
            pv: currentLiveEval.pv.length ? currentLiveEval.pv : [currentLiveEval.bestMove],
          }]
        : [];
    return rawLines.slice(0, 2).map((line) => ({
      multipv: line.multipv,
      firstUci: line.bestMove || line.pv[0] || "",
      scoreText: formatEngineScore(line.score),
      sanLine: formatPvLineToSan(fen, line.pv.length ? line.pv : [line.bestMove]),
      depth: line.depth,
    })).filter((r) => Boolean(r.sanLine));
  }, [currentLiveEval, fen, isGameOver]);

  const highlightCandidateMove = (uci: string) => {
    if (!uci || uci.length < 4 || pausedRef.current || isAiTurn(gameRef.current)) return;
    const match = gameRef.current
      .moves({ verbose: true })
      .find((m) => m.from + m.to + (m.promotion || "") === uci || m.from + m.to === uci.slice(0, 4));
    if (match) {
      setHint({ fen: gameRef.current.fen(), move: match });
    }
  };

  useLayoutEffect(() => {
    registerVoiceHandler(handleVoiceTranscript);
    return () => registerVoiceHandler(null);
  });
  useEffect(() => () => window.clearTimeout(analysisTimerRef.current), []);

  return (
    <div
      className="app-root"
      data-game-mode={mode}
      data-animations={prefs.appearance.animations ? "on" : "off"}
      data-fullscreen-mode={isFullscreen ? "true" : "false"}
      data-fs-history={fsShowHistory ? "shown" : "hidden"}
    >
      {isGameOver && showModal && (
        <div className={`game-over-overlay cinematic-result ${winner ? "result-win" : "result-draw"}`}
          onKeyDown={event => {
            if (event.key === "Escape") closeResult();
            if (event.key !== "Tab") return;
            const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled])"));
            const first = buttons[0];
            const last = buttons[buttons.length - 1];
            if (!first || !last) return;
            if (event.shiftKey && (document.activeElement === first || document.activeElement === resultHeading.current)) {
              event.preventDefault(); last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault(); first.focus();
            }
          }}
        >
          <div className="result-particles" aria-hidden="true">
            {Array.from({ length: 16 }, (_, i) => (
              <span key={i} style={{ "--particle-x": `${(i * 37 + 9) % 100}%`, "--particle-delay": `${i * 65}ms` } as React.CSSProperties}/>
            ))}
          </div>
          <div className="game-over-modal cinematic-modal" role="dialog" aria-modal="true" aria-labelledby="result-heading" aria-describedby="result-description">
            <div className="result-emblem" aria-hidden="true">{winner ? "♔" : "½"}</div>
            <h2 id="result-heading" ref={resultHeading} tabIndex={-1} className="result-heading">{winner ? "Checkmate" : game.isStalemate() ? "Stalemate" : "Draw"}</h2>
            <p id="result-description" className="result-text">{gameStatus}</p>
            {winner && <p className="winner-text">Winner: {winner}</p>}

            {!analysis && !isAnalyzing && (
              <button className="ghost-btn" style={{ margin: '15px 0' }} onClick={() => void runAnalysis()}>
                Analyze Game (CPL)
              </button>
            )}

            {isAnalyzing && (
              <div className="analysis-progress" role="status" aria-live="polite">
                <p className="analyzing-text">
                  Analyzing move {analysisProgress?.completed ?? 0} / {analysisProgress?.total ?? moves.length}
                  {analysisProgress?.currentMoveSan ? ` (${analysisProgress.currentMoveSan})` : ""}...
                </p>
                <button className="ghost-btn danger" onClick={cancelAnalysis}>
                  Cancel Analysis
                </button>
              </div>
            )}

            {analysis && (
              <div className="analysis-summary">
                <div className="analysis-row">
                  <div className="accuracy-box white">
                    <span className="accuracy-val">
                      {analysis.whiteAcpl !== null ? `${analysis.whiteAcpl}` : "—"}
                    </span>
                    <span className="accuracy-label">White Avg CP Loss</span>
                  </div>
                  <div className="accuracy-box black">
                    <span className="accuracy-val">
                      {analysis.blackAcpl !== null ? `${analysis.blackAcpl}` : "—"}
                    </span>
                    <span className="accuracy-label">Black Avg CP Loss</span>
                  </div>
                </div>
                <div className="stats-grid">
                  <div className="stat-item blunder">
                    <span>{analysis.whiteCounts.blunder} / {analysis.blackCounts.blunder}</span>
                    <label>Blunders</label>
                  </div>
                  <div className="stat-item mistake">
                    <span>{analysis.whiteCounts.mistake} / {analysis.blackCounts.mistake}</span>
                    <label>Mistakes</label>
                  </div>
                  <div className="stat-item">
                    <span>{analysis.whiteCounts.inaccuracy} / {analysis.blackCounts.inaccuracy}</span>
                    <label>Inaccuracies</label>
                  </div>
                  <div className="stat-item">
                    <span>{analysis.whiteCounts.best} / {analysis.blackCounts.best}</span>
                    <label>Best Moves</label>
                  </div>
                </div>
                {(() => {
                  const keyMoments = analysis.moves
                    .filter((m) => m.classification === "blunder" || m.classification === "mistake" || m.classification === "inaccuracy")
                    .sort((a, b) => b.centipawnLoss - a.centipawnLoss)
                    .slice(0, 5);
                  if (!keyMoments.length) {
                    return <p className="analysis-note">No significant mistakes detected at depth {analysis.engineDepth}.</p>;
                  }
                  return (
                    <div className="analysis-moments">
                      <p className="analysis-moments-title">Key moments (White / Black CPL)</p>
                      <ul>
                        {keyMoments.map((m) => (
                          <li key={m.ply}>
                            <strong>{m.moveNumber}{m.color === "w" ? "." : "..."} {m.san}</strong>{" "}
                            <span className={`cpl-tag cpl-${m.classification}`}>{m.classification}</span>{" "}
                            <span>({formatEngineScore(m.evalBefore)} &rarr; {formatEngineScore(m.evalAfter)})</span>
                            <div className="analysis-explanation">{m.explanation}</div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })()}
                <p className="analysis-note">{analysis.disclaimer}</p>
              </div>
            )}

            {controlPrompt && <div className="handsfree-confirm" role="status">
              <p>{controlPrompt}</p>
              <div className="assistance-actions">
                <button className="ghost-btn" onClick={() => confirmControl(true)}>Yes, confirm</button>
                <button className="ghost-btn" onClick={() => confirmControl(false)}>Cancel</button>
              </div>
            </div>}
            <div className="modal-actions">
              <button className="primary-btn" onClick={handleNewGame}>
                New Game
              </button>
              <button className="ghost-btn" onClick={closeResult} style={{ width: '100%', justifyContent: 'center' }}>
                Back to Board
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="app-shell v32-shell">
        <nav className="v32-icon-rail" aria-label="Workspace navigation">
          <Link to="/" className="v32-monogram" onClick={confirmLeaveGame("/")} title="Vocal Chess Home" aria-label="Vocal Chess Home">
            V
          </Link>
          <Link to="/modes" className="v32-rail-link" onClick={confirmLeaveGame("/modes")} title="Game Modes" aria-label="Game Modes">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" />
            </svg>
          </Link>
          <Link to={`/game/${mode}`} className="v32-rail-link v32-rail-link-active" title="Play Workspace" aria-label="Play Workspace" aria-current="page">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 19h14M7 16l2-8 3 3 3-3 2 8z" />
            </svg>
          </Link>
          <Link to="/dashboard" className="v32-rail-link" onClick={confirmLeaveGame("/dashboard")} title="Dashboard" aria-label="Dashboard">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 13h8V3H3zM13 21h8v-6h-8zM13 3h8v8h-8zM3 21h8v-4H3z" />
            </svg>
          </Link>
          <Link to="/assistant" className="v32-rail-link" onClick={confirmLeaveGame("/assistant")} title="AI Assistant" aria-label="AI Assistant">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
          </Link>
          <Link to="/history" className="v32-rail-link" onClick={confirmLeaveGame("/history")} title="History & Analytics" aria-label="History and Analytics">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 3v18h18" /><path d="m7 14 4-4 4 3 5-6" />
            </svg>
          </Link>
          <Link to="/settings" className="v32-rail-link" onClick={confirmLeaveGame("/settings")} title="Settings & Voice" aria-label="Settings and Voice">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.66.08 1.24.5 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </Link>
          <span className="v32-rail-spacer" aria-hidden="true" />
          <button
            type="button"
            className="v32-rail-link"
            onClick={() => updateAppearance({ uiTheme: effectiveTheme === "dark" ? "light" : "dark" })}
            title={effectiveTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            aria-label={effectiveTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          >
            {effectiveTheme === "dark" ? "☀" : "☾"}
          </button>
        </nav>

        <header className="app-header vc-game-header v32-ribbon">
          <div className="vc-game-title-block">
            <h1 ref={headingRef} tabIndex={-1} className="app-title game-mode-heading" aria-label={`Vocal Chess, ${modeConfig.title}`}>Vocal Chess</h1>
            <div className="game-mode-label">
              <span className="game-mode-dot" aria-hidden="true" />
              {modeConfig.title}
            </div>
          </div>
          <div className="header-actions vc-game-toolbar">
            <Link to="/modes" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={confirmLeaveGame("/modes")}>
              ← Modes
            </Link>
            <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={handleNewGame}>
              New Game
            </button>
            <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={handleUndo} disabled={!moves.length}>
              Undo
            </button>
            <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" aria-pressed={paused} onClick={() => setGamePaused(!paused)}>
              {paused ? "Resume" : "Pause"}
            </button>
            <button
              type="button"
              className="ds-btn ds-btn-secondary ds-btn-sm"
              onClick={() => changePlayerColor(playerColor === "w" ? "b" : "w")}
              aria-label={`Play as ${playerColor === "w" ? "Black" : "White"}. Currently playing as ${playerColor === "w" ? "White" : "Black"}.`}
            >
              Side: {playerColor === "w" ? "White" : "Black"}
            </button>
            <button
              type="button"
              className={`ds-btn ds-btn-sm ${isAiMode ? "ds-btn-primary" : "ds-btn-secondary"}`}
              onClick={() => setOpponent(!isAiMode)}
            >
              {isAiMode ? "Computer: ON" : "Play Computer"}
            </button>
            <button
              type="button"
              className="ds-btn ds-btn-ghost ds-btn-sm"
              onClick={() => {
                const next = !prefs.appearance.animations;
                setAnimations(next);
                updateAppearance({ animations: next });
              }}
              aria-pressed={prefs.appearance.animations}
            >
              Anim: {prefs.appearance.animations ? "On" : "Off"}
            </button>
            <div className="vc-view-segmented" role="group" aria-label="Board view mode">
              <button
                type="button"
                className="vc-view-seg-btn"
                aria-pressed={activeViewMode === "2d"}
                onClick={() => setViewMode("2d")}
              >
                2D
              </button>
              <button
                type="button"
                className="vc-view-seg-btn"
                aria-pressed={activeViewMode === "3d"}
                onClick={() => setViewMode("3d")}
              >
                3D
              </button>
            </div>
            <button
              type="button"
              className="ds-btn ds-btn-ghost ds-btn-sm"
              aria-expanded={quickCustomizeOpen}
              onClick={() => setQuickCustomizeOpen((v) => !v)}
            >
              Customize
            </button>
            {!isFullscreen && (
              <button type="button" className="ds-btn ds-btn-sm ds-btn-ghost vc-fullscreen-toggle"
                ref={fullscreenToggleRef} aria-pressed={false} onClick={toggleFullscreen}>
                Fullscreen
              </button>
            )}
          </div>
          {isFullscreen && (
            <div className="vc-fs-critical-actions">
                <button
                  type="button"
                  className={`ds-btn ds-btn-sm vc-fs-mic-btn ${fsMicActive ? "ds-btn-danger" : "ds-btn-secondary"}`}
                  aria-pressed={fsMicActive}
                  aria-label={fsMicActive ? "Stop voice recognition" : "Start voice recognition"}
                  title={fsMicActive ? "Stop listening (Ctrl+M)" : "Start listening (Ctrl+M)"}
                  onClick={toggleFullscreenMic}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                    <line x1="12" x2="12" y1="19" y2="22" />
                  </svg>
                  <span>{fsMicActive ? "Listening" : "Mic"}</span>
                </button>
                <button
                  type="button"
                  className="ds-btn ds-btn-secondary ds-btn-sm"
                  aria-pressed={fsShowHistory}
                  onClick={() => setFsShowHistory((v) => !v)}
                >
                  {fsShowHistory ? "Hide Moves" : "Show Moves"}
                </button>
              <button type="button" className="ds-btn ds-btn-sm ds-btn-primary vc-fullscreen-toggle"
                ref={fullscreenToggleRef} aria-pressed={true} onClick={toggleFullscreen}>
                Exit Fullscreen
              </button>
            </div>
          )}
        </header>

        <main id="main-content" className="app-main v32-main" tabIndex={-1}>
          <section className="board-section v32-stage">
            {(savedRecord && moves.length === 0) || engineError || webglFallbackMsg || (isFullscreen && (controlPrompt || ambiguousChoices.length > 0)) ? (
              <div className="vc-fs-overlay-stack" aria-live="polite">
                {savedRecord && moves.length === 0 && (
                  <div className="saved-game-banner" role="status">
                    <span>
                      Unfinished game found ({savedRecord.moveCount} moves, {GAME_MODES[savedRecord.mode].title} mode).
                    </span>
                    <div className="assistance-actions">
                      <button className="ds-btn ds-btn-primary ds-btn-sm" onClick={() => handleRestoreSaved(savedRecord)}>Restore Game</button>
                      <button className="ds-btn ds-btn-danger ds-btn-sm" onClick={discardSavedGame}>Discard</button>
                    </div>
                  </div>
                )}
                {engineError && (
                  <p className="ds-toast ds-toast-warning" role="status">{engineError}</p>
                )}
                {webglFallbackMsg && (
                  <p className="ds-toast ds-toast-info" role="status">{webglFallbackMsg}</p>
                )}
                {isFullscreen && controlPrompt && (
                  <div className="handsfree-confirm" role="status">
                    <p>{controlPrompt}</p>
                    <div className="assistance-actions">
                      <button className="ghost-btn" onClick={() => confirmControl(true)}>Yes, confirm</button>
                      <button className="ghost-btn" onClick={() => confirmControl(false)}>Cancel</button>
                    </div>
                  </div>
                )}
                {isFullscreen && ambiguousChoices.length > 0 && (
                  <div className="ambiguity-panel">
                    <p className="ambiguity-title">Confirm the intended move:</p>
                    <div className="ambiguity-options">
                      {ambiguousChoices.map((m, i) => (
                        <button key={moveKey(m)} onClick={() => executeClarification(m)} className="ghost-btn primary-bordered">
                          {i + 1}. {m.san} ({m.from} &rarr; {m.to})
                        </button>
                      ))}
                      <button onClick={clearClarification} className="ghost-btn danger">Cancel</button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
            {quickCustomizeOpen && (
              <div className="vc-3d-quick-panel" role="region" aria-label="Quick board and 3D customization" style={{ gridTemplateColumns: "1fr" }}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
                  <label>
                    <span>Board theme</span>
                    <select
                      value={prefs.appearance.boardTheme}
                      onChange={(e) => updateAppearance({ boardTheme: e.target.value as BoardThemeId })}
                    >
                      {BOARD_THEMES.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>Piece style</span>
                    <select
                      value={prefs.appearance.pieceStyle}
                      onChange={(e) => updateAppearance({ pieceStyle: e.target.value as PieceStyleId })}
                    >
                      {PIECE_STYLES.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>3D Camera</span>
                    <select
                      value={prefs.appearance.cameraPreset}
                      onChange={(e) => updateAppearance({ cameraPreset: e.target.value as CameraPresetPref })}
                    >
                      {CAMERA_PRESETS.map((c) => (
                        <option key={c.id} value={c.id}>{c.label}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>3D Quality</span>
                    <select
                      value={prefs.appearance.graphicsQuality}
                      onChange={(e) => updateAppearance({ graphicsQuality: e.target.value as GraphicsQualityPref })}
                    >
                      <option value="auto">Auto (Adaptive)</option>
                      <option value="high">High (Shadows + Reflections)</option>
                      <option value="balanced">Balanced</option>
                      <option value="lite">Lite (Fast / Low GPU)</option>
                    </select>
                  </label>
                </div>
                <details style={{ marginTop: 4 }}>
                  <summary style={{ cursor: "pointer", fontSize: "0.76rem", color: "var(--ds-accent-text)", fontWeight: 600 }}>
                    Visual board &amp; piece preview gallery
                  </summary>
                  <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 10 }}>
                    <BoardThemeGallery compact value={prefs.appearance.boardTheme} onChange={(boardTheme) => updateAppearance({ boardTheme })} />
                    <PieceStyleGallery compact value={prefs.appearance.pieceStyle} boardTheme={prefs.appearance.boardTheme} onChange={(pieceStyle) => updateAppearance({ pieceStyle })} />
                  </div>
                </details>
              </div>
            )}
            {activeViewMode === "3d" && (
              <div className="vc-3d-toolbar" role="toolbar" aria-label="3D camera views">
                {CAMERA_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`ds-btn ds-btn-sm ${prefs.appearance.cameraPreset === p.id ? "ds-btn-primary" : "ds-btn-ghost"}`}
                    onClick={() => updateAppearance({ cameraPreset: p.id })}
                    aria-pressed={prefs.appearance.cameraPreset === p.id}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}
            <div className={`card board-event-card vc-board-stage v32-stage-inner ${game.isCheck() && !isGameOver ? "board-check-active" : ""}`} data-view-mode={activeViewMode}>
              {game.isCheck() && !isGameOver && (
                <div className="check-banner" key={fen} role="status">
                  <span aria-hidden="true" className="check-banner-icon">♔</span>
                  <strong>CHECK</strong>
                  <span>{game.turn() === "w" ? "White" : "Black"} king is under attack</span>
                </div>
              )}

              {/* Opponent Strip */}
              <div className="vc-player-strip v32-strip-offset">
                <div className="vc-player-id">
                  <span className={`vc-side-dot ${opponentColor === "w" ? "vc-dot-w" : "vc-dot-b"}`} aria-hidden="true" />
                  <strong>{isAiMode ? `Computer (${ENGINE_BACKEND_LABELS[engineBackend]})` : `Opponent (${opponentColor === "w" ? "White" : "Black"})`}</strong>
                  <CapturedPieces pieces={opponentCaptured} color={playerColor} styleId={prefs.appearance.pieceStyle} edge={opponentEdge} label="Captured pieces" />
                </div>
                <div className="vc-player-actions">
                  {isAiMode && (
                    <span className="ds-badge" title="Active chess engine backend">
                      {ENGINE_BACKEND_LABELS[engineBackend]}
                    </span>
                  )}
                  {isAiThinking && <span className="ds-badge ds-badge-accent">Thinking...</span>}
                  {paused && <span className="ds-badge ds-badge-warning" role="status">Paused</span>}
                  {game.turn() === opponentColor && !isGameOver && !paused && <span className="ds-badge ds-badge-success">To move</span>}
                </div>
              </div>

              <div className="v32-board-with-eval">
                <div className="v32-eval-col" aria-label={`Live engine evaluation: ${evalLabel}`}>
                  <div className={`v32-eval-bar ${playerColor === "b" ? "v32-eval-flipped" : ""}`} role="meter" aria-label="White winning chance" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(evalPct)}>
                    <div className="v32-eval-fill-w" style={{ height: `${evalPct}%` }} />
                  </div>
                  <span className="v32-eval-readout">{evalLabel}</span>
                </div>
                {activeViewMode === "3d" ? (
                  <React.Suspense
                    fallback={
                      <div className="vc-3d-loading" role="status">
                        Loading interactive 3D chessboard...
                      </div>
                    }
                  >
                    <ChessBoard3D
                      fen={fen}
                      onMove={handleSquareClick}
                      lastMoveSquares={lastMoveSquares}
                      checkedSquare={checkedSquare}
                      motionMove={motionMove}
                      animations={effectiveAnimations}
                      showCoordinates={prefs.appearance.showCoordinates}
                      showLastMove={prefs.appearance.lastMoveHighlight}
                      showLegalMoves={beginnerMode && legalHighlights && prefs.appearance.legalHighlights && !paused && !isAiTurn(game) && !isGameOver}
                      hintMove={beginnerMode && hint?.fen === fen && !paused && !isAiTurn(game) ? hint.move : null}
                      boardTheme={prefs.appearance.boardTheme}
                      pieceStyle={prefs.appearance.pieceStyle}
                      orientation={playerColor}
                      cameraPreset={prefs.appearance.cameraPreset}
                      quality={prefs.appearance.graphicsQuality}
                      onWebGLFallback={(reason) => {
                        setWebglFallbackMsg(`3D unavailable (${reason}) — switched to accessible 2D board.`);
                        setViewMode("2d");
                      }}
                    />
                  </React.Suspense>
                ) : (
                  <ChessBoard
                    fen={fen}
                    onMove={handleSquareClick}
                    lastMoveSquares={lastMoveSquares}
                    animatingSquare={animatingSquare}
                    motionMove={motionMove}
                    checkedSquare={checkedSquare}
                    animations={effectiveAnimations}
                    showCoordinates={prefs.appearance.showCoordinates}
                    showLastMove={prefs.appearance.lastMoveHighlight}
                    pieceStyle={prefs.appearance.pieceStyle}
                    orientation={playerColor}
                    showLegalMoves={beginnerMode && legalHighlights && prefs.appearance.legalHighlights && !paused && !isAiTurn(game) && !isGameOver}
                    hintMove={beginnerMode && hint?.fen === fen && !paused && !isAiTurn(game) ? hint.move : null}
                  />
                )}
              </div>

              {/* Player Strip */}
              <div className="vc-player-strip v32-strip-offset">
                <div className="vc-player-id">
                  <span className={`vc-side-dot ${playerColor === "w" ? "vc-dot-w" : "vc-dot-b"}`} aria-hidden="true" />
                  <strong>You ({playerColor === "w" ? "White" : "Black"})</strong>
                  <CapturedPieces pieces={playerCaptured} color={opponentColor} styleId={prefs.appearance.pieceStyle} edge={playerEdge} label="Your captured pieces" />
                </div>
                <div className="vc-player-actions">
                  <span className="ds-badge" aria-live="polite">{gameStatus}</span>
                  <button type="button" className="ds-btn ds-btn-ghost ds-btn-sm" onClick={() => repeatLastAnnouncement()} title="Repeat last spoken announcement">
                    Repeat
                  </button>
                  <button type="button" className="ds-btn ds-btn-ghost ds-btn-sm" onClick={() => stopSpeaking()} title="Stop speaking">
                    Stop
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section className="side-section vc-right-rail v32-dock">
            <div className="v32-sanctuary-voice" aria-label="Voice and narration controls">
              <div className="v32-voice-cta-row">
                <span className="ds-badge ds-badge-accent">Voice &amp; Narration</span>
                <Link to="/settings" className="ds-btn ds-btn-ghost ds-btn-sm" onClick={confirmLeaveGame("/settings")}>
                  Voice Settings
                </Link>
              </div>
              <p className="v32-voice-status-text" role="status">
                {assistanceText || "Speak a move, ask a coaching question, or press Ctrl+M to toggle the microphone."}
              </p>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={() => repeatLastAnnouncement()}>
                  Repeat Last
                </button>
                <button type="button" className="ds-btn ds-btn-ghost ds-btn-sm" onClick={() => stopSpeaking()}>
                  Stop Speech
                </button>
              </div>
            </div>

            <div className="v32-eval-lines" aria-label="Live engine candidate lines">
              <div className="v32-eval-lines-header">
                <span>Engine Lines (MultiPV)</span>
                <span>
                  {isGameOver
                    ? "Game over"
                    : paused
                      ? "Paused"
                      : currentLiveEval
                        ? `d${currentLiveEval.depth}`
                        : isLiveEvalBusy
                          ? "Evaluating..."
                          : "Ready"}
                </span>
              </div>
              {liveCandidateRows.length > 0 ? (
                liveCandidateRows.map((row) => (
                  <button
                    key={row.multipv}
                    type="button"
                    className="v32-eval-line-btn"
                    onClick={() => highlightCandidateMove(row.firstUci)}
                    title={beginnerMode ? "Highlight this suggested move on the board" : "Verified engine candidate line"}
                  >
                    <span className="v32-eval-pv-text">{row.multipv}. {row.sanLine}</span>
                    <span className="v32-score-pill">{row.scoreText}</span>
                  </button>
                ))
              ) : (
                <p className="v32-eval-empty">
                  {isGameOver
                    ? "Position is finished. Open Analyze Game (CPL) for a full review."
                    : paused
                      ? "Resume the game to refresh live evaluations."
                      : isLiveEvalBusy || isAiThinking
                        ? "Evaluating current position..."
                        : "Play a move or wait briefly for verified engine lines."}
                </p>
              )}
            </div>
            <div className="ds-tabs vc-rail-tabs" role="tablist" aria-label="Game panel view">
              {([
                { id: "all" as const, label: "Overview" },
                { id: "moves" as const, label: "Moves" },
                ...(beginnerMode
                  ? [{ id: "coach" as const, label: "Coach" }]
                  : accessibleMode
                    ? [{ id: "coach" as const, label: "Access" }]
                    : []),
                { id: "tools" as const, label: "PGN & Study" },
              ]).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={rightTab === t.id}
                  className="ds-tab"
                  onClick={() => setRightTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {!isFullscreen && handsFreeMode && (rightTab === "all" || rightTab === "coach") && (
              <section className="card handsfree-card" aria-labelledby="handsfree-title">
                <h2 id="handsfree-title" className="card-title">Hands-free controls</h2>
                <p>Speak a move or a game command. The microphone stays connected while changing pages.</p>
                <div className="handsfree-command-list">
                  <span>Play computer</span><span>Play with a friend</span>
                  <span>Pause game</span><span>Resume game</span>
                  <span>Undo last move</span><span>Restart game</span>
                  <span>Change mode</span><span>Go home</span>
                  <span>Analyze game</span><span>Help</span>
                </div>
                <button className="ghost-btn" onClick={() => sayAssistance(CONTROL_HELP)}>Read control commands</button>
                {controlPrompt && <div className="handsfree-confirm" role="status">
                  <p>{controlPrompt}</p>
                  <div className="assistance-actions">
                    <button className="ghost-btn" onClick={() => confirmControl(true)}>Yes, confirm</button>
                    <button className="ghost-btn" onClick={() => confirmControl(false)}>Cancel</button>
                  </div>
                </div>}
              </section>
            )}
            {!isFullscreen && !handsFreeMode && controlPrompt && (
              <div className="handsfree-confirm" role="status">
                <p>{controlPrompt}</p>
                <div className="assistance-actions">
                  <button className="ghost-btn" onClick={() => confirmControl(true)}>Yes, confirm</button>
                  <button className="ghost-btn" onClick={() => confirmControl(false)}>Cancel</button>
                </div>
              </div>
            )}
            {!accessibleMode && assistanceText && <p className="assistance-output" role="status">{assistanceText}</p>}
            {accessibleMode && (rightTab === "all" || rightTab === "coach") && (
              <section className="card assistance-card" aria-labelledby="assistance-title">
                <div className="card-header">
                  <h2 id="assistance-title" className="card-title">Voice assistance</h2>
                </div>
                <p className="assistance-description">Ask about the current position without making a move. Tab to the board, use arrow keys to explore, and Enter to select a square.</p>
                <label className="assistance-toggle">
                  <input type="checkbox" checked={announceMoves} onChange={event => setAnnounceMoves(event.target.checked)} />
                  Announce every move and game status
                </label>
                <div className="assistance-actions">
                  <button className="ghost-btn" onClick={() => sayAssistance(answerAssistance(game, { kind: "board" }, isAiMode ? playerColor : game.turn()))}>Describe board</button>
                  <button className="ghost-btn" onClick={() => sayAssistance(answerAssistance(game, { kind: "last" }, isAiMode ? playerColor : game.turn()))}>Last move</button>
                  <button className="ghost-btn" onClick={() => sayAssistance(handsFreeMode ? CONTROL_HELP : answerAssistance(game, { kind: "help" }, isAiMode ? playerColor : game.turn()))}>Voice help</button>
                  <button className="ghost-btn" onClick={() => window.speechSynthesis?.cancel()}>Stop speech</button>
                </div>
                <p className="assistance-output" role="status">{assistanceText || "Try saying: What is on E four?"}</p>
              </section>
            )}
            {developerMode && pipelineResult && (
              <div className="pipeline-panel">
                <div className="pipeline-step"><span className="label">Raw:</span> "{pipelineResult.rawTranscript}"</div>
                <div className="pipeline-step"><span className="label">Norm:</span> "{pipelineResult.normalizedCommand}"</div>
                <div className="pipeline-step"><span className="label">Parsed:</span> {pipelineResult.parsedStr}</div>
                <div className={`pipeline-feedback ${pipelineResult.action === 'error' ? 'error' : ''}`}>
                  {pipelineResult.interpretationFeedback}
                </div>
              </div>
            )}
            {!isFullscreen && ambiguousChoices.length > 0 && (
              <div className="ambiguity-panel">
                <p className="ambiguity-title">Confirm the intended move:</p>
                <div className="ambiguity-options">
                  {ambiguousChoices.map((m, i) => (
                    <button key={moveKey(m)} onClick={() => executeClarification(m)} className="ghost-btn primary-bordered">
                      {i + 1}. {m.san} ({m.from} &rarr; {m.to})
                    </button>
                  ))}
                  <button onClick={clearClarification} className="ghost-btn danger">Cancel</button>
                </div>
              </div>
            )}
            {!beginnerMode && !accessibleMode && rightTab === "coach" && (
              <section className="card pgn-card" aria-label="Coach note">
                <p className="analysis-note" style={{ margin: 0 }}>
                  Live coaching is turned off in distraction-free Normal mode. Switch to{" "}
                  <Link to="/game/beginner" style={{ color: "var(--ds-accent-text)" }}>Beginner Mode</Link> or open the{" "}
                  <Link to="/assistant" style={{ color: "var(--ds-accent-text)" }}>AI Assistant</Link>.
                </p>
              </section>
            )}
            {beginnerMode && (rightTab === "all" || rightTab === "coach") && <BeginnerPanel
              difficulty={difficulty} onDifficulty={setDifficulty}
              hints={hintsEnabled} onHints={updateHints}
              legal={legalHighlights} onLegal={setLegalHighlights}
              feedback={coachFeedback} messages={coachMessages} onAsk={askCoach}
            />}
            {(isFullscreen || rightTab === "all" || rightTab === "moves") && <div className="card moves-card">
              <div className="card-header">
                <span className="card-title">Moves</span>
              </div>
              <div className="history-tags">
                <div />
                <div className="history-tag history-tag-white">White</div>
                <div className="history-tag history-tag-black">Black</div>
              </div>
              <div className="moves-list">
                {moves.length === 0 && (
                  <p className="empty-state">No moves yet. Start the game!</p>
                )}
                {moves.length > 0 && (
                  <ol>
                    {(() => {
                      const rows: JSX.Element[] = [];
                      for (let i = 0; i < moves.length; i += 2) {
                        rows.push(
                          <li key={i} className="moves-row">
                            <span className="move-number">
                              {moves[i].moveNumber}.
                            </span>
                            <span className="move-san">
                              {moves[i]?.san || ""}
                            </span>
                            <span className="move-san">
                              {moves[i + 1]?.san || ""}
                            </span>
                          </li>
                        );
                      }
                      return rows;
                    })()}
                    <div ref={movesEndRef} />
                  </ol>
                )}
              </div>
            </div>}
            {(rightTab === "all" || rightTab === "tools") && <section className="card pgn-card" aria-labelledby="pgn-heading">
              <div className="card-header">
                <h2 id="pgn-heading" className="card-title">PGN &amp; Saved Game</h2>
              </div>
              <div className="assistance-actions">
                <button className="ghost-btn" disabled={!moves.length} onClick={() => { downloadPgn(); setPgnStatus("PGN downloaded."); }}>
                  Download PGN
                </button>
                <button className="ghost-btn" disabled={!moves.length} onClick={() => void handleCopyPgn()}>
                  Copy PGN
                </button>
              </div>
              <textarea
                className="pgn-textarea"
                aria-label="Paste PGN to import"
                placeholder="Paste PGN text here to import a game..."
                rows={3}
                value={pgnInput}
                onChange={(e) => setPgnInput(e.target.value)}
              />
              <div className="assistance-actions">
                <button className="ghost-btn" disabled={!pgnInput.trim()} onClick={handleImportSubmit}>
                  Import PGN
                </button>
              </div>
              {pgnStatus && <p className="pgn-status" role="status">{pgnStatus}</p>}
            </section>}
            {(rightTab === "all" || rightTab === "tools") && (() => {
              const panel = (
                <LearningPracticePanel
                  profile={learningProfile}
                  exercise={activeExercise}
                  intelligenceMode={intelligenceMode}
                  providerStatus={providerStatus}
                  isAgentBusy={isAgentBusy}
                  syncStatusLabel={
                    !isAuthenticated
                      ? "Local browser storage (Sign in for cloud sync)"
                      : authBackend === "supabase"
                        ? syncNotice || "Cloud Sync · Supabase"
                        : "Local Account Storage"
                  }
                  onToggleIntelligenceMode={(m) => void setIntelligenceMode(m)}
                  onCancelAgent={cancelAgent}
                  onToggleEnabled={(enabled) => {
                    const next = { ...learningProfile, enabled };
                    setLearningProfile(next);
                    saveLearningProfile(next);
                  }}
                  onRequestReset={() => setPendingResetLearning(true)}
                  onStartPractice={() => setActiveExercise(selectNextExercise(learningProfile))}
                  onCompleteExercise={(ex) => {
                    const next = recordExerciseCompleted(learningProfile, ex.id);
                    setLearningProfile(next);
                    saveLearningProfile(next);
                    if (isAuthenticated) {
                      const entry = {
                        topic: "Practice Completed",
                        summary: `Solved ${ex.title} (${ex.category}).`,
                        sourceKind: "practice" as const,
                      };
                      recordAccountMemory(user.id, entry);
                      void syncLearning(next);
                      void syncMemory(entry);
                    }
                    recordTelemetryEvent("exercise_completed", "info", `Completed ${ex.category} drill`);
                  }}
                />
              );
              return mode === "normal" && rightTab === "all" ? (
                <details className="v4-normal-extras">
                  <summary>Study, AI Status &amp; Learning History (optional)</summary>
                  {panel}
                </details>
              ) : panel;
            })()}
          </section>
        </main>

        <PromotionDialog
          open={pendingPromotion !== null}
          color={pendingPromotion?.color ?? "w"}
          from={pendingPromotion?.from ?? ""}
          to={pendingPromotion?.to ?? ""}
          onSelect={handleSelectPromotion}
          onCancel={() => setPendingPromotion(null)}
        />

        <ConfirmDialog
          open={pendingResetLearning}
          title="Reset learning history?"
          description="This clears your local game counts, mistakes, opening habits, and completed practice exercises."
          confirmLabel="Reset history"
          cancelLabel="Cancel"
          onConfirm={() => {
            setPendingResetLearning(false);
            setLearningProfile(resetLearningProfile());
            setActiveExercise(null);
          }}
          onCancel={() => setPendingResetLearning(false)}
        />

        <ConfirmDialog
          open={pendingLeaveTarget !== null}
          title="Leave current game?"
          description="Your unfinished game is saved locally and can be restored when you return."
          confirmLabel="Leave game"
          cancelLabel="Stay"
          onConfirm={() => {
            const target = pendingLeaveTarget;
            setPendingLeaveTarget(null);
            if (target) navigate(target);
          }}
          onCancel={() => setPendingLeaveTarget(null)}
        />

        <ConfirmDialog
          open={pendingImportPgn !== null}
          title="Replace current game?"
          description={`Importing this PGN (${pendingImportPgn?.moveCount ?? 0} moves) will overwrite your current board position.`}
          confirmLabel="Import & replace"
          cancelLabel="Cancel"
          onConfirm={() => {
            const item = pendingImportPgn;
            setPendingImportPgn(null);
            if (item) loadPgnIntoGame(item.pgn, "Imported PGN");
          }}
          onCancel={() => setPendingImportPgn(null)}
        />

        <footer className="app-footer">
          <span>Vocal Chess 4.0 · Atelier, Instrument &amp; Sanctuary workspace · Live Stockfish evaluation</span>
        </footer>
      </div>
    </div>
  );
};

export default App;

