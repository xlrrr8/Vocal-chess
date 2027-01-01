import React, { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import AppShell from "./components/AppShell";
import { GAME_MODES, MODE_ORDER } from "./gameModes";

const ModeSelection: React.FC = () => {
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    document.title = "Choose your mode | Vocal Chess";
    titleRef.current?.focus();
  }, []);

  return (
    <AppShell
      title="Choose your mode"
      subtitle="Select how you want to play Vocal Chess. Launch directly in interactive 3D or accessible 2D."
    >
      <h2 ref={titleRef} tabIndex={-1} className="sr-only">
        Available gameplay modes
      </h2>
      <div className="v4-modes-grid">
        {MODE_ORDER.map((mode) => {
          const config = GAME_MODES[mode];
          const accessibleFirst = mode === "visually-impaired" || mode === "physically-disabled";
          return (
            <article key={mode} className="v4-mode-card" data-mode={mode}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span className="v4-bento-icon" aria-hidden="true">{config.symbol}</span>
                {accessibleFirst && <span className="ds-badge">Accessibility first</span>}
              </div>
              <h2>{config.title}</h2>
              <p>{config.description}</p>
              <div className="v4-mode-actions">
                {accessibleFirst ? <>
                  <Link to={`/game/${mode}?view=2d`} className="ds-btn ds-btn-primary">Play in 2D →</Link>
                  <Link to={`/game/${mode}?view=3d`} className="ds-btn ds-btn-secondary">Play in 3D</Link>
                </> : <>
                  <Link to={`/game/${mode}?view=3d`} className="ds-btn ds-btn-primary">Play in 3D →</Link>
                  <Link to={`/game/${mode}?view=2d`} className="ds-btn ds-btn-secondary">Play in 2D</Link>
                </>}
              </div>
            </article>
          );
        })}
      </div>

      <p className="ds-card-subtitle" style={{ marginTop: 20 }}>
        Visually Impaired mode includes spoken board assistance and full keyboard arrow navigation in 2D.
        Physically Disabled mode includes hands-free game controls. Beginner mode includes an offline coach,
        legal move highlights, and configurable Stockfish difficulty.
      </p>
    </AppShell>
  );
};

export default ModeSelection;
