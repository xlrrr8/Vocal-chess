import React from "react";
import { BOARD_THEMES } from "../chess/boardThemes";
import { PIECE_STYLES, ChessPieceSvg } from "../chess/pieceStyles";
import type { PieceColor, PieceType } from "../chess/pieceStyles";
import { usePreferences } from "../platform/preferences/PreferencesContext";
import type { BoardSize } from "../platform/preferences/preferencesStore";

const PREVIEW_ROWS: Array<Array<{ t: PieceType; c: PieceColor } | null>> = [
  [{ t: "r", c: "b" }, { t: "n", c: "b" }, { t: "q", c: "b" }, { t: "k", c: "b" }],
  [{ t: "p", c: "b" }, { t: "b", c: "b" }, null, { t: "p", c: "b" }],
  [null, { t: "p", c: "w" }, { t: "b", c: "w" }, null],
  [{ t: "r", c: "w" }, { t: "n", c: "w" }, { t: "q", c: "w" }, { t: "k", c: "w" }],
];

const BoardCustomizer: React.FC = () => {
  const { prefs, updateAppearance, resetPreferences } = usePreferences();
  const { appearance } = prefs;

  return (
    <div className="vc-customizer-grid">
      <div className="ds-card">
        <h3 className="ds-card-title">Live Board &amp; Piece Preview</h3>
        <p className="ds-card-subtitle">Preview updates immediately as you pick any board theme or piece style.</p>
        <div
          className="vc-mini-board"
          role="img"
          aria-label={`Live preview showing ${appearance.boardTheme} board with ${appearance.pieceStyle} pieces`}
        >
          {PREVIEW_ROWS.map((row, rIdx) =>
            row.map((cell, cIdx) => {
              const dark = (rIdx + cIdx) % 2 === 1;
              return (
                <div
                  key={`${rIdx}-${cIdx}`}
                  className={`vc-mini-sq ${dark ? "vc-mini-dark" : "vc-mini-light"}`}
                >
                  {cell && <ChessPieceSvg type={cell.t} color={cell.c} styleId={appearance.pieceStyle} />}
                </div>
              );
            })
          )}
        </div>
        <div style={{ marginTop: 14, display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={resetPreferences}>
            Reset All to Defaults
          </button>
        </div>
      </div>

      <div className="ds-card">
        <h3 className="ds-card-title">Board Theme (7)</h3>
        <div className="vc-swatch-grid" role="radiogroup" aria-label="Board theme">
          {BOARD_THEMES.map((theme) => {
            const active = appearance.boardTheme === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`vc-swatch-card ${active ? "vc-swatch-active" : ""}`}
                onClick={() => updateAppearance({ boardTheme: theme.id })}
              >
                <span className="vc-swatch-pair" aria-hidden="true">
                  <span style={{ background: theme.light }} />
                  <span style={{ background: theme.dark }} />
                </span>
                <span className="vc-swatch-name">{theme.name}</span>
              </button>
            );
          })}
        </div>

        <h3 className="ds-card-title" style={{ marginTop: 20 }}>Piece Style (7 Original SVG Sets)</h3>
        <div className="vc-swatch-grid" role="radiogroup" aria-label="Chess piece style">
          {PIECE_STYLES.map((style) => {
            const active = appearance.pieceStyle === style.id;
            return (
              <button
                key={style.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`vc-swatch-card ${active ? "vc-swatch-active" : ""}`}
                onClick={() => updateAppearance({ pieceStyle: style.id })}
              >
                <span className="vc-piece-preview" aria-hidden="true">
                  <ChessPieceSvg type="n" color="w" styleId={style.id} />
                  <ChessPieceSvg type="k" color="b" styleId={style.id} />
                </span>
                <span className="vc-swatch-name">{style.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="ds-card" style={{ gridColumn: "1 / -1" }}>
        <h3 className="ds-card-title">Board Display &amp; Feedback</h3>
        <div className="vc-settings-two-col">
          <label className="ds-label">
            <span>Board size preference</span>
            <select
              className="ds-select"
              value={appearance.boardSize}
              onChange={(e) => updateAppearance({ boardSize: e.target.value as BoardSize })}
            >
              <option value="compact">Compact</option>
              <option value="standard">Standard (auto-fit viewport)</option>
              <option value="large">Large</option>
            </select>
          </label>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <label className="ds-toggle-row">
              <span>Show coordinates (a–h, 1–8)</span>
              <input
                type="checkbox"
                checked={appearance.showCoordinates}
                onChange={(e) => updateAppearance({ showCoordinates: e.target.checked })}
              />
            </label>
            <label className="ds-toggle-row">
              <span>Legal move highlights</span>
              <input
                type="checkbox"
                checked={appearance.legalHighlights}
                onChange={(e) => updateAppearance({ legalHighlights: e.target.checked })}
              />
            </label>
            <label className="ds-toggle-row">
              <span>Last-move highlight</span>
              <input
                type="checkbox"
                checked={appearance.lastMoveHighlight}
                onChange={(e) => updateAppearance({ lastMoveHighlight: e.target.checked })}
              />
            </label>
            <label className="ds-toggle-row">
              <span>Piece slide animations</span>
              <input
                type="checkbox"
                checked={appearance.animations}
                onChange={(e) => updateAppearance({ animations: e.target.checked })}
              />
            </label>
            <label className="ds-toggle-row">
              <span>Sound effects</span>
              <input
                type="checkbox"
                checked={appearance.soundEffects}
                onChange={(e) => updateAppearance({ soundEffects: e.target.checked })}
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BoardCustomizer;
