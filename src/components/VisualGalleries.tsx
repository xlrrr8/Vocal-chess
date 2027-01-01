// Visual Board Theme & Piece Style Galleries showing real textured 4x4 board previews
// and rendered piece silhouettes (shared across SettingsPage and in-game Customizer).

import React from "react";
import { BOARD_THEMES } from "../chess/boardThemes";
import { ChessPieceSvg, PIECE_STYLES } from "../chess/pieceStyles";
import type { BoardThemeId, PieceStyleId } from "../platform/preferences/preferencesStore";

interface BoardThemeGalleryProps {
  value: BoardThemeId;
  onChange: (next: BoardThemeId) => void;
  compact?: boolean;
}

export const BoardThemeGallery: React.FC<BoardThemeGalleryProps> = ({
  value,
  onChange,
  compact = false,
}) => (
  <div
    className={`v4-gallery-grid ${compact ? "v4-gallery-compact" : ""}`}
    role="radiogroup"
    aria-label="Board themes"
  >
    {BOARD_THEMES.map((theme) => {
      const selected = theme.id === value;
      return (
        <button
          key={theme.id}
          type="button"
          role="radio"
          aria-checked={selected}
          className={`v4-gallery-card ${selected ? "v4-gallery-selected" : ""}`}
          onClick={() => onChange(theme.id)}
        >
          <div className="v4-board-swatch" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((idx) => {
              const r = Math.floor(idx / 4);
              const c = idx % 4;
              const dark = (r + c) % 2 === 1;
              const isLast = (r === 1 && c === 2) || (r === 2 && c === 1);
              return (
                <span
                  key={idx}
                  style={{
                    background: isLast
                      ? dark
                        ? theme.lastMoveDark
                        : theme.lastMoveLight
                      : dark
                        ? theme.dark
                        : theme.light,
                  }}
                />
              );
            })}
          </div>
          <div className="v4-gallery-meta">
            <strong>{theme.name}</strong>
            {!compact && <span>{theme.description}</span>}
          </div>
        </button>
      );
    })}
  </div>
);

interface PieceStyleGalleryProps {
  value: PieceStyleId;
  onChange: (next: PieceStyleId) => void;
  boardTheme: BoardThemeId;
  compact?: boolean;
}

export const PieceStyleGallery: React.FC<PieceStyleGalleryProps> = ({
  value,
  onChange,
  boardTheme,
  compact = false,
}) => {
  const theme = BOARD_THEMES.find((t) => t.id === boardTheme) ?? BOARD_THEMES[0];
  return (
    <div
      className={`v4-gallery-grid ${compact ? "v4-gallery-compact" : ""}`}
      role="radiogroup"
      aria-label="Piece styles"
    >
      {PIECE_STYLES.map((style) => {
        const selected = style.id === value;
        return (
          <button
            key={style.id}
            type="button"
            role="radio"
            aria-checked={selected}
            className={`v4-gallery-card ${selected ? "v4-gallery-selected" : ""}`}
            onClick={() => onChange(style.id)}
          >
            <div className="v4-piece-swatch" aria-hidden="true">
              <span className="v4-piece-cell" style={{ background: theme.light }}>
                <ChessPieceSvg type="k" color="w" styleId={style.id} />
              </span>
              <span className="v4-piece-cell" style={{ background: theme.dark }}>
                <ChessPieceSvg type="q" color="w" styleId={style.id} />
              </span>
              <span className="v4-piece-cell" style={{ background: theme.light }}>
                <ChessPieceSvg type="n" color="b" styleId={style.id} />
              </span>
              <span className="v4-piece-cell" style={{ background: theme.dark }}>
                <ChessPieceSvg type="r" color="b" styleId={style.id} />
              </span>
            </div>
            <div className="v4-gallery-meta">
              <strong>{style.name}</strong>
              {!compact && <span>{style.description}</span>}
            </div>
          </button>
        );
      })}
    </div>
  );
};
