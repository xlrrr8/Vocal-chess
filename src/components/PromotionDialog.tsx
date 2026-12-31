import React, { useEffect, useRef } from "react";

export type PromotionPiece = "q" | "r" | "b" | "n";

interface PromotionDialogProps {
  open: boolean;
  color: "w" | "b";
  from: string;
  to: string;
  onSelect: (piece: PromotionPiece) => void;
  onCancel: () => void;
}

const PROMOTION_OPTIONS: Array<{ piece: PromotionPiece; label: string; white: string; black: string }> = [
  { piece: "q", label: "Queen", white: "♕", black: "♛" },
  { piece: "r", label: "Rook", white: "♖", black: "♜" },
  { piece: "b", label: "Bishop", white: "♗", black: "♝" },
  { piece: "n", label: "Knight", white: "♘", black: "♞" },
];

/**
 * Accessible, keyboard-trapped modal dialog for selecting pawn promotion pieces
 * (including underpromotions to Rook, Bishop, or Knight).
 */
const PromotionDialog: React.FC<PromotionDialogProps> = ({
  open,
  color,
  from,
  to,
  onSelect,
  onCancel,
}) => {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    headingRef.current?.focus();
    return () => {
      previousFocusRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="game-over-overlay"
      role="presentation"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onCancel();
          return;
        }
        if (event.key !== "Tab") return;
        const buttons = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled])")
        );
        if (!buttons.length) return;
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (
          event.shiftKey &&
          (document.activeElement === first || document.activeElement === headingRef.current)
        ) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }}
    >
      <div
        className="game-over-modal cinematic-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="promotion-dialog-title"
        aria-describedby="promotion-dialog-desc"
      >
        <h2 id="promotion-dialog-title" ref={headingRef} tabIndex={-1}>
          Promote pawn
        </h2>
        <p id="promotion-dialog-desc" className="result-text">
          Choose a piece for your pawn moving from {from} to {to}.
        </p>
        <div className="promotion-grid" role="group" aria-label="Promotion pieces">
          {PROMOTION_OPTIONS.map((opt) => (
            <button
              key={opt.piece}
              type="button"
              className="ghost-btn promotion-btn"
              onClick={() => onSelect(opt.piece)}
              aria-label={`Promote to ${opt.label}`}
            >
              <span className="promotion-glyph" aria-hidden="true">
                {color === "w" ? opt.white : opt.black}
              </span>
              <span>{opt.label}</span>
            </button>
          ))}
        </div>
        <div className="modal-actions">
          <button
            type="button"
            className="ghost-btn"
            style={{ width: "100%", justifyContent: "center" }}
            onClick={onCancel}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};

export default PromotionDialog;
