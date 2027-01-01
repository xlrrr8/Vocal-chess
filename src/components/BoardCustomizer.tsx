import React, { useMemo } from "react";
import { ChessPieceSvg } from "../chess/pieceStyles";
import type { PieceColor, PieceType } from "../chess/pieceStyles";
import { BoardThemeGallery, PieceStyleGallery } from "./VisualGalleries";
import { CAMERA_PRESETS } from "../chess3d/cameraPresets";
import { detectWebGLSupport } from "../chess3d/webglDetect";
import { usePreferences } from "../platform/preferences/PreferencesContext";
import type {
  BoardSize,
  BoardViewMode,
  CameraPresetPref,
  GraphicsQualityPref,
} from "../platform/preferences/preferencesStore";

const PREVIEW_ROWS: Array<Array<{ t: PieceType; c: PieceColor } | null>> = [
  [{ t: "r", c: "b" }, { t: "n", c: "b" }, { t: "q", c: "b" }, { t: "k", c: "b" }],
  [{ t: "p", c: "b" }, { t: "b", c: "b" }, null, { t: "p", c: "b" }],
  [null, { t: "p", c: "w" }, { t: "b", c: "w" }, null],
  [{ t: "r", c: "w" }, { t: "n", c: "w" }, { t: "q", c: "w" }, { t: "k", c: "w" }],
];

const BoardCustomizer: React.FC = () => {
  const { prefs, updateAppearance, resetPreferences } = usePreferences();
  const { appearance } = prefs;
  const webgl = useMemo(() => detectWebGLSupport(), []);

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
        <div style={{ marginTop: 14, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={resetPreferences}>
            Reset All to Defaults
          </button>
          <span className={`ds-badge ${webgl.supported ? "ds-badge-success" : "ds-badge-warning"}`}>
            {webgl.supported ? `WebGL Ready (${webgl.version})` : "WebGL Unavailable · 2D Fallback Active"}
          </span>
        </div>
      </div>

      <div className="ds-card">
        <h3 className="ds-card-title">3D Engine &amp; Display</h3>
        <p className="ds-card-subtitle">
          {webgl.supported
            ? webgl.isSoftware
              ? "Software WebGL detected — Balanced or Lite quality recommended for smooth motion."
              : "Hardware WebGL detected — enjoy full shadows, clearcoat marble, and studio reflections."
            : webgl.reason || "Using accessible 2D board automatically."}
        </p>
        <div className="auth-form">
          <label className="ds-label">
            <span>Default gameplay view</span>
            <select
              className="ds-select"
              value={appearance.boardViewMode}
              onChange={(e) => updateAppearance({ boardViewMode: e.target.value as BoardViewMode })}
            >
              <option value="2d">2D Classic (Keyboard &amp; Screen-Reader First)</option>
              <option value="3d">3D Studio (Interactive Orbit &amp; PBR Materials)</option>
            </select>
          </label>
          <label className="ds-label">
            <span>Default 3D camera angle</span>
            <select
              className="ds-select"
              value={appearance.cameraPreset}
              onChange={(e) => updateAppearance({ cameraPreset: e.target.value as CameraPresetPref })}
            >
              {CAMERA_PRESETS.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </label>
          <label className="ds-label">
            <span>3D graphics quality tier</span>
            <select
              className="ds-select"
              value={appearance.graphicsQuality}
              onChange={(e) => updateAppearance({ graphicsQuality: e.target.value as GraphicsQualityPref })}
            >
              <option value="auto">Auto (Adaptive for device)</option>
              <option value="high">High (2048px Shadows + Reflections)</option>
              <option value="balanced">Balanced (1024px Shadows)</option>
              <option value="lite">Lite (Low GPU / Fast Battery)</option>
            </select>
          </label>
          <label className="ds-label">
            <span>2D board size preference</span>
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
        </div>
      </div>

      <div className="ds-card" style={{ gridColumn: "1 / -1" }}>
        <h3 className="ds-card-title">Board Theme Gallery (7 Procedural Themes)</h3>
        <p className="ds-card-subtitle">Each theme applies to both 2D squares and 3D procedural PBR materials (wood, marble, slate, felt, metal).</p>
        <BoardThemeGallery
          value={appearance.boardTheme}
          onChange={(boardTheme) => updateAppearance({ boardTheme })}
        />
      </div>

      <div className="ds-card" style={{ gridColumn: "1 / -1" }}>
        <h3 className="ds-card-title">Piece Style Gallery (7 Original 2D &amp; 3D Sets)</h3>
        <p className="ds-card-subtitle">Sculpted silhouettes previewed live against your selected board theme.</p>
        <PieceStyleGallery
          value={appearance.pieceStyle}
          boardTheme={appearance.boardTheme}
          onChange={(pieceStyle) => updateAppearance({ pieceStyle })}
        />
      </div>

      <div className="ds-card" style={{ gridColumn: "1 / -1" }}>
        <h3 className="ds-card-title">Board Display &amp; Feedback</h3>
        <div className="vc-settings-two-col">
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
            <span>Piece slide / jump animations</span>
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
  );
};

export default BoardCustomizer;
