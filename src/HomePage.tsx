import React, { useEffect } from "react";
import { Link } from "react-router-dom";
import knightHero from "./assets/hero_knight.png";
import abstractWaves from "./assets/abstract_waves.png";

const HomePage: React.FC = () => {
    useEffect(() => { document.title = "Vocal Chess"; }, []);
    return (
        <div className="home-page">
            <div className="home-container">
                <main id="main-content" tabIndex={-1}>
                {/* Hero Section */}
                <section className="hero-section">
                    <div className="hero-grid">
              <div className="hero-content">
                <div className="hero-badge">Vocal Chess 3.1</div>
                <h1 className="hero-title">Vocal Chess</h1>
                <p className="hero-subtitle">
                  Accessible voice-first chess powered by Stockfish 19.0.2 WASM, natural spoken narration, customizable boards &amp; piece sets, and tool-grounded AI coaching.
                </p>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <Link to="/modes" className="cta-button">
                    <span>Start Playing</span>
                    <span className="arrow">→</span>
                  </Link>
                  <Link to="/settings" className="ds-btn ds-btn-secondary ds-btn-lg">
                    Customize Board &amp; Voice
                  </Link>
                </div>
              </div>
                        <div className="hero-image-container">
                            <img
                                src={abstractWaves}
                                alt="Voice Abstract"
                                className="hero-image"
                            />
                            <div className="hero-image-glow"></div>
                        </div>
                    </div>
                </section>

                {/* Features Section */}
                <section className="description-section">
                    <div className="description-grid">
                        <div className="description-visual">
                            <img
                                src={knightHero}
                                alt="Cyan Knight Hero"
                                className="side-visual"
                            />
                        </div>
                        <div className="description-content">
                            <h2 className="section-title">Play Chess Your Way</h2>
                            <div className="description-text">
                                <p>
                                    Vocal Chess is a modern implementation of the classic game, designed with a beautiful dark UI.
                                    Play against the built-in AI engine or face off with a friend on the same board.
                                </p>
                            </div>
                            <div className="instruction-grid">
                                <div className="instruction-item">
                                    <span className="instruction-icon">♟️</span>
                                    <div>
                                        <h4 className="instruction-title">Click to Move</h4>
                                        <p>Select a piece and click a destination square to make your move.</p>
                                    </div>
                                </div>
                                <div className="instruction-item">
                                    <span className="instruction-icon">🎙️</span>
                                    <div>
                                        <h4 className="instruction-title">Voice Control</h4>
                                        <p>Say natural chess commands like "knight to f3" using the available voice recognition engine.</p>
                                    </div>
                                </div>
                                <div className="instruction-item">
                                    <span className="instruction-icon">🤖</span>
                                    <div>
                                        <h4 className="instruction-title">AI Engine</h4>
                                        <p>Stockfish 19.0.2 WASM engine with Minimax fallback and configurable difficulty.</p>
                                    </div>
                                </div>
                                <div className="instruction-item">
                                    <span className="instruction-icon">📊</span>
                                    <div>
                                        <h4 className="instruction-title">In-depth Analysis</h4>
                                        <p>Review your games with real centipawn-loss calculations and tactical explanations.</p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>
                </main>

                {/* Footer */}
                <footer className="home-footer">
                    <p>Built with React, TypeScript, chess.js, and Stockfish WASM</p>
                </footer>
            </div>
        </div>
    );
};

export default HomePage;
