import React, { useEffect } from "react";
import { Link } from "react-router-dom";
import AppShell from "./components/AppShell";
import Hero3DShowcase from "./chess3d/Hero3DShowcase";
import { GAME_MODES, MODE_ORDER } from "./gameModes";

const HomePage: React.FC = () => {
  useEffect(() => {
    document.title = "Vocal Chess 4.0 — 3D Accessible Voice & AI Chess";
  }, []);

  return (
    <AppShell title="Vocal Chess" hideHeader>
      <section className="v4-home-hero" aria-labelledby="v4-hero-title">
        <div>
          <span className="v4-hero-eyebrow">Accessible chess · 2D &amp; 3D</span>
          <h1 id="v4-hero-title" className="v4-hero-heading">
            Crafted 3D chess, built for your voice.
          </h1>
          <p className="v4-hero-copy">
            Play, learn and improve at your own pace. Choose a sculpted 3D board or accessible 2D,
            make moves with your voice, and get coaching grounded in your games.
          </p>
          <div className="v4-hero-ctas">
            <Link to="/modes" className="ds-btn ds-btn-primary">
              Start Playing →
            </Link>
            <Link to="/game/beginner?view=3d" className="ds-btn ds-btn-secondary">
              Launch 3D Studio
            </Link>
            <Link to="/settings" className="ds-btn ds-btn-ghost">
              Board &amp; Voice
            </Link>
          </div>
        </div>

        <Hero3DShowcase />
      </section>

      <section className="v4-section" aria-labelledby="v4-pillars-heading">
        <h2 id="v4-pillars-heading" className="v4-section-title">
          Built for play, study, and accessibility
        </h2>
        <div className="v4-bento-grid">
          <Link to="/game/beginner?view=3d" className="v4-bento-card">
            <span className="v4-bento-icon" aria-hidden="true">◈</span>
            <h3>Sculpted 3D &amp; 2D Parity</h3>
            <p>Seven board finishes and seven piece collections. Switch viewpoints without losing your game.</p>
          </Link>
          <Link to="/settings" className="v4-bento-card">
            <span className="v4-bento-icon" aria-hidden="true">♪</span>
            <h3>Voice &amp; Natural Narration</h3>
            <p>Speak moves naturally and listen to clear spoken feedback. An optional neural voice runs on your device.</p>
          </Link>
          <Link to="/assistant" className="v4-bento-card">
            <span className="v4-bento-icon" aria-hidden="true">✦</span>
            <h3>Stockfish 19 + AI Coach</h3>
            <p>Explore candidate moves, review mistakes, and practice tactics with the chess engine and AI coach.</p>
          </Link>
          <Link to="/dashboard" className="v4-bento-card">
            <span className="v4-bento-icon" aria-hidden="true">◫</span>
            <h3>Cloud Accounts &amp; Progress</h3>
            <p>Save games, personalize your profile, and track achievements earned through real practice.</p>
          </Link>
        </div>
      </section>

      <section className="v4-section" aria-labelledby="v4-modes-preview">
        <h2 id="v4-modes-preview" className="v4-section-title">
          Four dedicated modes
        </h2>
        <div className="v4-bento-grid">
          {MODE_ORDER.map((m) => {
            const cfg = GAME_MODES[m];
            return (
              <Link key={m} to={`/game/${m}`} className="v4-bento-card">
                <span className="v4-bento-icon" aria-hidden="true">{cfg.symbol}</span>
                <h3>{cfg.title}</h3>
                <p>{cfg.description}</p>
              </Link>
            );
          })}
        </div>
      </section>

      <footer style={{ marginTop: 32, paddingTop: 16, borderTop: "1px solid var(--ds-border)", color: "var(--ds-text-muted)", fontSize: "0.82rem", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <span>Vocal Chess 4.0 · React 18 · TypeScript · Three.js / R3F · Stockfish 19 WASM · chess.js</span>
        <span>Open-source development · Original procedural artwork</span>
      </footer>
    </AppShell>
  );
};

export default HomePage;
