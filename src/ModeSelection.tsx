import React, { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { GAME_MODES, MODE_ORDER } from "./gameModes";

const ModeSelection: React.FC = () => {
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    document.title = "Choose your mode | Vocal Chess";
    titleRef.current?.focus();
  }, []);

  return (
    <div className="mode-page">
      <main id="main-content" className="mode-shell" tabIndex={-1} aria-labelledby="mode-title">
        <div className="mode-navigation" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <Link to="/" className="ds-btn ds-btn-secondary ds-btn-sm">
            ← Back to Home
          </Link>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link to="/assistant" className="ds-btn ds-btn-ghost ds-btn-sm">AI Assistant</Link>
            <Link to="/history" className="ds-btn ds-btn-ghost ds-btn-sm">History &amp; Stats</Link>
            <Link to="/settings" className="ds-btn ds-btn-secondary ds-btn-sm">Board &amp; Voice</Link>
          </div>
        </div>

        <header className="mode-intro">
          <h1 id="mode-title" ref={titleRef} tabIndex={-1}>Choose your mode</h1>
          <p>Select how you want to play Vocal Chess. Say a mode name or its option number.</p>
        </header>

        <div className="mode-grid">
          {MODE_ORDER.map((mode, index) => {
            const config = GAME_MODES[mode];
            return (
              <Link
                key={mode}
                to={`/game/${mode}`}
                className="mode-option"
                data-mode={mode}
                aria-labelledby={`mode-name-${mode}`}
                aria-describedby={`mode-description-${mode}`}
              >
                <span className="mode-symbol" aria-hidden="true">{config.symbol}</span>
                <h2 id={`mode-name-${mode}`}>{config.title}</h2>
                <p id={`mode-description-${mode}`}>{config.description}</p>
                <span className="mode-action">Option {index + 1} · Select mode <span aria-hidden="true">→</span></span>
              </Link>
            );
          })}
        </div>

        <p className="mode-stage-note">
          Visually Impaired mode includes spoken board assistance and keyboard navigation.
          Physically Disabled mode includes hands-free game controls. Beginner mode includes an offline coach, legal move highlights, and computer difficulty settings.
        </p>
      </main>
    </div>
  );
};

export default ModeSelection;
