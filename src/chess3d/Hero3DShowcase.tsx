// Homepage centerpiece showcase featuring our ACTUAL live interactive 3D chessboard
// (Ruy Lopez opening on Royal Wood / Marble with sculpted pieces).
// Falls back gracefully to a styled 2D ChessBoard when WebGL is unavailable.

import React, { useMemo, useState } from "react";
import ChessBoard from "../ChessBoard";
import { Chess } from "chess.js";
import type { Move } from "chess.js";
import { BOARD_THEMES } from "../chess/boardThemes";
import type { BoardThemeId, PieceStyleId } from "../platform/preferences/preferencesStore";
import { detectWebGLSupport } from "./webglDetect";

const ChessBoard3D = React.lazy(() => import("./ChessBoard3D"));

const SHOWCASE_FEN = "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3";

const PRESETS: Array<{ label: string; boardTheme: BoardThemeId; pieceStyle: PieceStyleId }> = [
  { label: "Royal Wood", boardTheme: "royal-wood", pieceStyle: "royal" },
  { label: "Marble & Gold", boardTheme: "marble", pieceStyle: "royal" },
  { label: "Midnight Glass", boardTheme: "midnight", pieceStyle: "modern" },
];

const Hero3DShowcase: React.FC = () => {
  const webgl = useMemo(() => detectWebGLSupport(), []);
  const [presetIdx, setPresetIdx] = useState(0);
  const [webglFailed, setWebglFailed] = useState(!webgl.supported);
  const [fen, setFen] = useState(SHOWCASE_FEN);
  const [lastMove, setLastMove] = useState<Move | null>(null);
  const [notice, setNotice] = useState("");
  const game = useMemo(() => new Chess(fen), [fen]);
  const move = (from: string, to: string) => {
    try {
      const next = new Chess(fen);
      const played = next.move({ from, to, promotion: "q" });
      setFen(next.fen());
      setLastMove(played);
      setNotice(played.san);
    } catch { setNotice("Choose a legal move."); }
  };
  const reset = () => { setFen(SHOWCASE_FEN); setLastMove(null); setNotice(""); };
  const active = PRESETS[presetIdx];
  const themeDef = BOARD_THEMES.find((t) => t.id === active.boardTheme) ?? BOARD_THEMES[0];

  return (
    <div className="v4-hero-showcase" aria-label="Interactive 3D chess showcase">
      <div className="v4-hero-stage">
        {!webglFailed ? (
          <React.Suspense
            fallback={
              <div className="v4-hero-fallback">
                <span>Loading 3D studio chessboard...</span>
              </div>
            }
          >
            <ChessBoard3D
              fen={fen}
              onMove={move}
              lastMoveSquares={lastMove ? { from: lastMove.from, to: lastMove.to } : { from: "f1", to: "b5" }}
              motionMove={lastMove}
              showLegalMoves={true}
              checkedSquare={null}
              animations={true}
              showCoordinates={true}
              showLastMove={true}
              boardTheme={active.boardTheme}
              pieceStyle={active.pieceStyle}
              orientation="w"
              cameraPreset="broadcast"
              quality={webgl.isSoftware ? "lite" : "balanced"}
              onWebGLFallback={() => setWebglFailed(true)}
            />
          </React.Suspense>
        ) : (
          <div
            className="v4-hero-2d-fallback"
            style={
              {
                "--board-light": themeDef.light,
                "--board-dark": themeDef.dark,
                "--board-last-light": themeDef.lastMoveLight,
                "--board-last-dark": themeDef.lastMoveDark,
              } as React.CSSProperties
            }
          >
            <ChessBoard
              fen={fen}
              onMove={move}
              lastMoveSquares={lastMove ? { from: lastMove.from, to: lastMove.to } : { from: "f1", to: "b5" }}
              motionMove={lastMove}
              showLegalMoves={true}
              animatingSquare={null}
              checkedSquare={null}
              animations={false}
              showCoordinates={true}
              showLastMove={true}
              pieceStyle={active.pieceStyle}
              orientation="w"
            />
            <span className="v4-hero-webgl-note" role="status">
              2D studio preview active (WebGL unavailable in this browser)
            </span>
          </div>
        )}
      </div>

      <div className="v4-hero-showcase-bar" role="group" aria-label="Preview chess material style">
        {PRESETS.map((p, i) => (
          <button
            key={p.label}
            type="button"
            className={`v4-chip-btn ${presetIdx === i ? "v4-chip-active" : ""}`}
            aria-pressed={presetIdx === i}
            onClick={() => setPresetIdx(i)}
          >
            {p.label}
          </button>
        ))}
        <button type="button" className="v4-chip-btn" onClick={reset}>Reset board</button>
        <span className="v4-hero-caption" role="status">{game.isGameOver() ? "Game over" : game.turn() === "w" ? "White to move" : "Black to move"}{notice ? " · " + notice : ""}</span>
        <span className="v4-hero-caption">
          {webglFailed ? "Interactive 2D preview" : "Drag to orbit · Scroll to zoom"}
        </span>
      </div>
    </div>
  );
};

export default Hero3DShowcase;
