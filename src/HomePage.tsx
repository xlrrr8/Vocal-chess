import React, { useEffect } from "react";
import { Link } from "react-router-dom";
import AppShell from "./components/AppShell";
import Hero3DShowcase from "./chess3d/Hero3DShowcase";
import { GAME_MODES, MODE_ORDER } from "./gameModes";

const HomePage: React.FC = () => {
  useEffect(() => {
    document.title = "Vocal Chess 5.0 — 3D Accessible Voice & AI Chess";
  }, []);

  return (
    <AppShell title="Vocal Chess" hideHeader>
      <section className="v4-home-hero" aria-labelledby="v4-hero-title">
        <div>
          <span className="v4-hero-eyebrow">Vocal Chess 5.0</span>
          <h1 id="v4-hero-title" className="v4-hero-heading">
            Crafted 3D chess, built for your voice.
          </h1>
          <p className="v4-hero-copy">
            Play by voice, mouse or keyboard, on a crafted 3D board or in accessible 2D.
            Learn at your own pace with spoken narration, live Stockfish analysis and board-aware AI coaching.
          </p>
          <div className="v4-hero-ctas">
            <Link to="/modes" className="ds-btn ds-btn-primary">
              Start Playing →
            </Link>
            <Link to="/online" className="ds-btn ds-btn-secondary">Play Online</Link>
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
            <p>7 procedural PBR board themes and 7 distinct piece sets with smooth move arcs and instant WebGL → 2D fallback.</p>
          </Link>
          <Link to="/settings" className="v4-bento-card">
            <span className="v4-bento-icon" aria-hidden="true">♪</span>
            <h3>Voice &amp; Natural Narration</h3>
            <p>Offline Vosk, Groq Whisper, or Browser Speech recognition with echo suppression and optional Kokoro-82M neural TTS.</p>
          </Link>
          <Link to="/assistant" className="v4-bento-card">
            <span className="v4-bento-icon" aria-hidden="true">✦</span>
            <h3>Stockfish 19 + AI Coach</h3>
            <p>Live MultiPV evaluation gauge, honest centipawn-loss game review, and tool-grounded tactical explanations.</p>
          </Link>
          <Link to="/dashboard" className="v4-bento-card">
            <span className="v4-bento-icon" aria-hidden="true">◫</span>
            <h3>Cloud Accounts &amp; Progress</h3>
            <p>Supabase Auth with RLS isolation, personalized avatars, real achievements, learning memory, and practice drills.</p>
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
        <span>Vocal Chess 5.0 · React 18 · TypeScript · Three.js / R3F · Stockfish 19 WASM · chess.js</span>
        <span>Zero paid APIs · Procedural CC0-clean original assets</span>
      </footer>
    </AppShell>
  );
};

export default HomePage;

