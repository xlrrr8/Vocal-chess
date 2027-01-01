import React, { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import type { Move, Square } from "chess.js";
import { ChessPieceSvg } from "./chess/pieceStyles";
import type { PieceStyleId } from "./platform/preferences/preferencesStore";

interface ChessBoardProps {
  fen: string;
  onMove: (from: string, to: string) => void;
  lastMoveSquares?: { from: string; to: string } | null;
  animatingSquare?: string | null;
  motionMove?: Move | null;
  checkedSquare?: string | null;
  animations?: boolean;
  showLegalMoves?: boolean;
  showCoordinates?: boolean;
  showLastMove?: boolean;
  pieceStyle?: PieceStyleId;
  hintMove?: { from: string; to: string } | null;
  orientation?: "w" | "b";
}
const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const RANKS = [8, 7, 6, 5, 4, 3, 2, 1];
const names: Record<string, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  onMove,
  lastMoveSquares,
  animatingSquare,
  motionMove,
  checkedSquare,
  animations = true,
  showLegalMoves = false,
  showCoordinates = true,
  showLastMove = true,
  pieceStyle = "classic-staunton",
  hintMove,
  orientation = "w",
}) => {
  const displayFiles = useMemo(() => (orientation === "b" ? [...FILES].reverse() : FILES), [orientation]);
  const displayRanks = useMemo(() => (orientation === "b" ? [...RANKS].reverse() : RANKS), [orientation]);
  const [selected, setSelected] = useState<string | null>(null);
  const [focused, setFocused] = useState(orientation === "b" ? "e7" : "e2");
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const chess = useMemo(() => new Chess(fen), [fen]);

  useEffect(() => setSelected(null), [fen]);
  const destinations = useMemo(
    () =>
      new Set(
        showLegalMoves && selected && !chess.isGameOver()
          ? chess.moves({ square: selected as Square, verbose: true }).map((m) => m.to)
          : []
      ),
    [showLegalMoves, selected, chess]
  );

  const handleSquareClick = (coord: string) => {
    if (showLegalMoves && chess.get(coord as Square)?.color === chess.turn() && selected !== coord) {
      setSelected(coord);
      return;
    }
    if (!selected) {
      if (showLegalMoves) return;
      setSelected(coord);
      return;
    }
    if (selected === coord) {
      setSelected(null);
      return;
    }
    onMove(selected, coord);
    setSelected(null);
  };

  const keyboard = (event: React.KeyboardEvent<HTMLButtonElement>, coord: string) => {
    const file = displayFiles.indexOf(coord[0]);
    const rank = displayRanks.indexOf(Number(coord[1]));
    if (event.key === "Escape") {
      setSelected(null);
      return;
    }

    let nextFile = file;
    let nextRank = rank;
    if (event.key === "ArrowLeft") nextFile = Math.max(0, file - 1);
    else if (event.key === "ArrowRight") nextFile = Math.min(7, file + 1);
    else if (event.key === "ArrowUp") nextRank = Math.max(0, rank - 1);
    else if (event.key === "ArrowDown") nextRank = Math.min(7, rank + 1);
    else if (event.key === "Home") nextFile = 0;
    else if (event.key === "End") nextFile = 7;
    else if (event.key === "PageUp") nextRank = 0;
    else if (event.key === "PageDown") nextRank = 7;
    else return;

    event.preventDefault();
    const next = displayFiles[nextFile] + displayRanks[nextRank];
    setFocused(next);
    refs.current[next]?.focus();
  };

  const renderPiece = (type: "p" | "n" | "b" | "r" | "q" | "k", color: "w" | "b", coord: string, start?: string) => {
    const style = start
      ? ({
          "--slide-x": `${(displayFiles.indexOf(start[0]) - displayFiles.indexOf(coord[0])) * 100}%`,
          "--slide-y": `${(displayRanks.indexOf(Number(start[1])) - displayRanks.indexOf(Number(coord[1]))) * 100}%`,
        } as React.CSSProperties)
      : undefined;
    return (
      <span
        aria-hidden="true"
        className={["piece", color === "w" ? "piece-white" : "piece-black", `piece-${type}`, start && animations ? "piece-slide" : ""].join(" ")}
        style={style}
      >
        <ChessPieceSvg type={type} color={color} styleId={pieceStyle} />
      </span>
    );
  };

  const activeMove = animations && animatingSquare && motionMove?.to === animatingSquare ? motionMove : null;
  const castle = activeMove?.san.startsWith("O-O")
    ? {
        from: (activeMove.san.startsWith("O-O-O") ? "a" : "h") + activeMove.to[1],
        to: (activeMove.san.startsWith("O-O-O") ? "d" : "f") + activeMove.to[1],
      }
    : null;

  return (
    <div
      className={`board-wrapper ${showCoordinates ? "" : "board-no-coords"}`}
      role="group"
      aria-label="Chessboard. Use arrow keys to move, Home or End for row edges, Page Up or Page Down for column edges. Enter or Space selects a square, then a destination. Escape clears the selection."
    >
      <div className="board-grid-container">
        {displayRanks.map((rank) =>
          displayFiles.map((file, fIdx) => {
            const coord = `${file}${rank}`;
            const dark = (FILES.indexOf(file) + RANKS.indexOf(rank)) % 2 === 1;
            const piece = chess.get(coord as Square);
            const from = activeMove?.to === coord ? activeMove.from : castle?.to === coord ? castle.from : undefined;
            const checked = checkedSquare === coord;
            const capture = activeMove?.to === coord && Boolean(activeMove.captured);
            const promote = activeMove?.to === coord && Boolean(activeMove.promotion);
            const legal = destinations.has(coord as Square);
            const isLast = showLastMove && (lastMoveSquares?.from === coord || lastMoveSquares?.to === coord);
            const label = `${coord[0]} ${coord[1]}, ${piece ? (piece.color === "w" ? "White" : "Black") + " " + names[piece.type] : "empty"}${checked ? ", king in check" : ""}${selected === coord ? ", selected" : ""}${legal ? ", legal destination" : ""}${hintMove?.from === coord ? ", suggested starting square" : hintMove?.to === coord ? ", suggested destination" : ""}`;
            const showRankCorner = showCoordinates && fIdx === 0;
            const showFileCorner = showCoordinates && rank === displayRanks[7];
            return (
              <div key={coord} className={`square-container ${from ? "square-moving" : ""}`}>
                <button
                  ref={(el) => {
                    refs.current[coord] = el;
                  }}
                  type="button"
                  tabIndex={focused === coord ? 0 : -1}
                  aria-label={label}
                  aria-pressed={selected === coord}
                  onFocus={() => setFocused(coord)}
                  onKeyDown={(e) => keyboard(e, coord)}
                  className={[
                    "square",
                    dark ? "square-dark" : "square-light",
                    selected === coord ? "square-selected" : "",
                    isLast ? "square-last-move" : "",
                    checked ? "square-in-check" : "",
                    promote ? "square-promotion" : "",
                    hintMove?.from === coord ? "coach-hint-from" : hintMove?.to === coord ? "coach-hint-to" : "",
                  ].join(" ")}
                  onClick={() => handleSquareClick(coord)}
                  draggable={Boolean(piece && piece.color === chess.turn())}
                  onDragStart={(event) => {
                    event.dataTransfer.setData("from", coord);
                    setSelected(coord);
                  }}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    const origin = event.dataTransfer.getData("from");
                    if (origin && origin !== coord) onMove(origin, coord);
                    setSelected(null);
                  }}
                >
                  {showRankCorner && (
                    <span className={`sq-coord sq-coord-rank ${dark ? "sq-coord-on-dark" : "sq-coord-on-light"}`} aria-hidden="true">
                      {rank}
                    </span>
                  )}
                  {showFileCorner && (
                    <span className={`sq-coord sq-coord-file ${dark ? "sq-coord-on-dark" : "sq-coord-on-light"}`} aria-hidden="true">
                      {file}
                    </span>
                  )}
                  {piece && renderPiece(piece.type, piece.color, coord, from)}
                  {legal && <span className={piece ? "coach-legal-ring" : "coach-legal-dot"} aria-hidden="true" />}
                  {checked && <span className="check-ring" aria-hidden="true" />}
                  {capture && <span className="capture-burst" aria-hidden="true" />}
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default ChessBoard;
