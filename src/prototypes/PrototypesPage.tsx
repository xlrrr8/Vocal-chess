import React, { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Chess } from "chess.js";
import type { Square } from "chess.js";
import { PremiumPieceSvg } from "./premiumPieces";
import type { PieceFinish } from "./premiumPieces";
import "./prototypes.css";

type VariantId = "atelier" | "instrument" | "sanctuary";
type ProtoTheme = "dark" | "light";

const INITIAL_PGN = "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const RANKS = [8, 7, 6, 5, 4, 3, 2, 1];

const VARIANT_META: Record<VariantId, { name: string; tagline: string; finish: PieceFinish; evalWhitePct: number; swatches: string[] }> = {
  atelier: {
    name: "Atelier",
    tagline: "Warm editorial chess club — walnut & ivory board, brass accent, slim 60px rail, open ledger.",
    finish: "ivory-ebony",
    evalWhitePct: 56,
    swatches: ["#171310", "#c8923a", "#e5d5bc", "#8c6240"],
  },
  instrument: {
    name: "Instrument",
    tagline: "Precision Braun-inspired studio — single 48px status ribbon, vertical eval gauge, maximum board area.",
    finish: "slate-silver",
    evalWhitePct: 58,
    swatches: ["#131619", "#2ea084", "#d7dce2", "#5c6876"],
  },
  sanctuary: {
    name: "Sanctuary",
    tagline: "Calm accessibility-first workspace — mineral sage palette, large tactile voice dock & generous targets.",
    finish: "mineral-cream",
    evalWhitePct: 55,
    swatches: ["#11191a", "#4aa39a", "#e7efee", "#537b78"],
  },
};

function makeInitialGame(): Chess {
  const g = new Chess();
  g.loadPgn(INITIAL_PGN);
  return g;
}

const PrototypeBoard: React.FC<{
  game: Chess;
  finish: PieceFinish;
  onMove: (from: string, to: string) => void;
}> = ({ game, finish, onMove }) => {
  const [selected, setSelected] = useState<string | null>(null);
  const lastMove = game.history({ verbose: true }).slice(-1)[0];

  const legalTargets = useMemo(() => {
    if (!selected) return new Set<string>();
    return new Set(game.moves({ square: selected as Square, verbose: true }).map((m) => m.to));
  }, [game, selected]);

  const handleSq = (sq: string) => {
    const piece = game.get(sq as Square);
    if (selected && legalTargets.has(sq)) {
      onMove(selected, sq);
      setSelected(null);
      return;
    }
    if (piece && piece.color === game.turn()) {
      setSelected(selected === sq ? null : sq);
      return;
    }
    setSelected(null);
  };

  return (
    <div className="p32-board-frame" role="group" aria-label="Interactive prototype chessboard">
      {RANKS.map((rank) =>
        FILES.map((file, fIdx) => {
          const sq = `${file}${rank}`;
          const dark = (FILES.indexOf(file) + RANKS.indexOf(rank)) % 2 === 1;
          const piece = game.get(sq as Square);
          const isLast = lastMove && (lastMove.from === sq || lastMove.to === sq);
          const isSel = selected === sq;
          const isLegal = legalTargets.has(sq);
          return (
            <button
              key={sq}
              type="button"
              className={[
                "p32-sq",
                dark ? "p32-sq-d" : "p32-sq-l",
                isLast ? "p32-sq-last" : "",
                isSel ? "p32-sq-sel" : "",
              ].join(" ")}
              aria-label={`${sq}${piece ? `, ${piece.color === "w" ? "White" : "Black"} ${piece.type}` : ""}`}
              onClick={() => handleSq(sq)}
            >
              {fIdx === 0 && (
                <span className={`p32-coord p32-coord-r ${dark ? "p32-coord-on-d" : "p32-coord-on-l"}`}>{rank}</span>
              )}
              {rank === 1 && (
                <span className={`p32-coord p32-coord-f ${dark ? "p32-coord-on-d" : "p32-coord-on-l"}`}>{file}</span>
              )}
              {piece && <PremiumPieceSvg type={piece.type} color={piece.color} finish={finish} />}
              {isLegal && <span className={piece ? "p32-ring" : "p32-dot"} aria-hidden="true" />}
            </button>
          );
        })
      )}
    </div>
  );
};

const MoveLedger: React.FC<{ game: Chess }> = ({ game }) => {
  const hist = game.history();
  const rows: Array<{ n: number; w: string; b: string }> = [];
  for (let i = 0; i < hist.length; i += 2) {
    rows.push({ n: i / 2 + 1, w: hist[i] || "", b: hist[i + 1] || "" });
  }
  return (
    <div className="p32-move-ledger" aria-label="Move ledger">
      {rows.map((r) => (
        <div key={r.n} className="p32-move-row">
          <span className="p32-move-num">{r.n}.</span>
          <strong>{r.w}</strong>
          <span>{r.b}</span>
        </div>
      ))}
    </div>
  );
};

const WaveBars: React.FC = () => (
  <span className="p32-wave-bars" aria-hidden="true">
    <span style={{ height: 6 }} />
    <span style={{ height: 14 }} />
    <span style={{ height: 9 }} />
    <span style={{ height: 16 }} />
    <span style={{ height: 7 }} />
  </span>
);

const PrototypesPage: React.FC = () => {
  const { variant } = useParams<{ variant?: string }>();
  const activeVariant: VariantId | null =
    variant === "atelier" || variant === "instrument" || variant === "sanctuary" ? variant : null;

  const [theme, setTheme] = useState<ProtoTheme>("dark");
  const [fen, setFen] = useState(() => makeInitialGame().fen());
  const [pgn, setPgn] = useState(INITIAL_PGN);
  const [modeLabel, setModeLabel] = useState<"Normal" | "Beginner" | "Visually Impaired" | "Physically Disabled">("Beginner");

  useEffect(() => {
    document.title = activeVariant
      ? `${VARIANT_META[activeVariant].name} Prototype | Vocal Chess 3.2`
      : "Design Prototypes | Vocal Chess 3.2";
  }, [activeVariant]);

  const game = useMemo(() => {
    const g = new Chess();
    try {
      g.loadPgn(pgn);
    } catch {
      g.load(fen);
    }
    return g;
  }, [pgn, fen]);

  const handleMove = (from: string, to: string) => {
    const next = new Chess();
    next.loadPgn(pgn);
    const moved = next.move({ from, to, promotion: "q" });
    if (moved) {
      setPgn(next.pgn());
      setFen(next.fen());
    }
  };

  const handleUndo = () => {
    const next = new Chess();
    next.loadPgn(pgn);
    next.undo();
    setPgn(next.pgn());
    setFen(next.fen());
  };

  const handleReset = () => {
    const init = makeInitialGame();
    setPgn(init.pgn());
    setFen(init.fen());
  };

  const turnWord = game.turn() === "w" ? "White to move" : "Black to move";

  const switcher = (
    <div className="p32-switcher" role="region" aria-label="Prototype switcher">
      <div className="p32-switcher-group">
        <span className="p32-sw-label">V3.2 Phase 1</span>
        <Link to="/prototypes" className={`p32-sw-btn ${!activeVariant ? "p32-sw-btn-active" : ""}`}>Compare</Link>
        <Link to="/prototypes/atelier" className={`p32-sw-btn ${activeVariant === "atelier" ? "p32-sw-btn-active" : ""}`}>A · Atelier</Link>
        <Link to="/prototypes/instrument" className={`p32-sw-btn ${activeVariant === "instrument" ? "p32-sw-btn-active" : ""}`}>B · Instrument</Link>
        <Link to="/prototypes/sanctuary" className={`p32-sw-btn ${activeVariant === "sanctuary" ? "p32-sw-btn-active" : ""}`}>C · Sanctuary</Link>
      </div>
      <div className="p32-switcher-group">
        <button type="button" className="p32-sw-btn" onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}>
          {theme === "dark" ? "Preview Light" : "Preview Dark"}
        </button>
        <Link to="/" className="p32-sw-btn">Exit Prototypes</Link>
      </div>
    </div>
  );

  // Gallery Overview (/prototypes)
  if (!activeVariant) {
    return (
      <div className="p32-root" style={{ background: "#0f1114", color: "#f3f4f6" }}>
        {switcher}
        <main className="p32-gallery">
          <p className="p32-section-kicker" style={{ color: "#9ca3af" }}>Vocal Chess 3.2 · Phase 1 Exploration</p>
          <h1 style={{ fontSize: "clamp(1.8rem, 3.2vw, 2.6rem)", margin: "0 0 10px", letterSpacing: "-0.02em" }}>
            Three Original Gameplay Design Directions
          </h1>
          <p style={{ color: "#9ca3af", maxWidth: 680, lineHeight: 1.55, margin: 0 }}>
            Built from scratch with zero legacy CSS inheritance and newly sculpted multi-bezier classic Staunton SVG pieces. Every direction is live, interactive, supports Light &amp; Dark themes, preserves all 4 accessibility modes, and adapts cleanly from desktop to mobile.
          </p>

          <div className="p32-gallery-grid">
            {(["atelier", "instrument", "sanctuary"] as VariantId[]).map((id, idx) => {
              const m = VARIANT_META[id];
              return (
                <Link key={id} to={`/prototypes/${id}`} className="p32-gallery-card">
                  <div className="p32-swatch-bar" aria-hidden="true">
                    {m.swatches.map((hex) => (
                      <span key={hex} style={{ background: hex }} />
                    ))}
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <h2 style={{ margin: 0, fontSize: "1.3rem" }}>
                      {String.fromCharCode(65 + idx)} · {m.name}
                    </h2>
                    <div style={{ display: "inline-flex", width: 52, height: 26 }}>
                      <PremiumPieceSvg type="n" color="w" finish={m.finish} />
                      <PremiumPieceSvg type="k" color="b" finish={m.finish} />
                    </div>
                  </div>
                  <p style={{ margin: 0, fontSize: "0.9rem", color: "#b5bcc6", lineHeight: 1.5 }}>{m.tagline}</p>
                  <span style={{ marginTop: "auto", fontWeight: 700, fontSize: "0.84rem", color: m.swatches[1] }}>
                    Open Live Prototype →
                  </span>
                </Link>
              );
            })}
          </div>
        </main>
      </div>
    );
  }

  const meta = VARIANT_META[activeVariant];

  // DIRECTION A — ATELIER (Warm Editorial Chess Club)
  if (activeVariant === "atelier") {
    return (
      <div className="p32-root p32-atelier" data-p32-theme={theme}>
        {switcher}
        <div className="p32-shell p32-shell-atelier">
          <nav className="p32-rail-atelier" aria-label="Atelier navigation">
            <span className="p32-brand-monogram" aria-hidden="true">V</span>
            <button type="button" className="p32-icon-btn p32-icon-btn-active" title="Play">♟</button>
            <button type="button" className="p32-icon-btn" title="AI Coach">✦</button>
            <button type="button" className="p32-icon-btn" title="History">◴</button>
            <button type="button" className="p32-icon-btn" title="Voice & Settings">◈</button>
          </nav>

          <main className="p32-stage-atelier">
            <div className="p32-board-col">
              <div className="p32-player-row">
                <div className="p32-player-meta">
                  <span className="p32-avatar-sq">SF</span>
                  <div>
                    <strong>Stockfish 19</strong>
                    <div style={{ fontSize: "0.75rem", color: "var(--p-muted)" }}>Local WASM · Easy</div>
                  </div>
                </div>
                {game.turn() === "b" && <span className="p32-turn-pill">Thinking</span>}
              </div>

              <PrototypeBoard game={game} finish={meta.finish} onMove={handleMove} />

              <div className="p32-player-row">
                <div className="p32-player-meta">
                  <span className="p32-avatar-sq">Y</span>
                  <div>
                    <strong>You · White</strong>
                    <div style={{ fontSize: "0.75rem", color: "var(--p-muted)" }}>{modeLabel} Mode</div>
                  </div>
                </div>
                <span className="p32-turn-pill">{turnWord}</span>
              </div>
            </div>
          </main>

          <aside className="p32-ledger-atelier">
            <div>
              <p className="p32-section-kicker">Ruy Lopez · Opening Ledger</p>
              <h1 className="p32-serif" style={{ margin: 0, fontSize: "1.65rem", fontWeight: 400 }}>
                Vocal Chess
              </h1>
            </div>

            <div className="p32-voice-card">
              <div className="p32-voice-row">
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <button type="button" className="p32-mic-orb" aria-label="Voice microphone">🎙</button>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: "0.86rem" }}>Voice Studio Ready</div>
                    <div style={{ fontSize: "0.74rem", color: "var(--p-muted)" }}>Press Ctrl+M or speak</div>
                  </div>
                </div>
                <WaveBars />
              </div>
            </div>

            <MoveLedger game={game} />

            <div>
              <p className="p32-section-kicker">Grounded Coach Note</p>
              <p style={{ margin: 0, fontSize: "0.88rem", lineHeight: 1.55, color: "var(--p-muted)" }}>
                “After <strong style={{ color: "var(--p-text)" }}>3…a6</strong>, Black challenges your bishop on B five. You may retreat calmly to A four or trade on C six.”
              </p>
            </div>

            <div className="p32-btn-row" style={{ marginTop: "auto" }}>
              <button type="button" className="p32-btn" onClick={handleUndo}>Undo</button>
              <button type="button" className="p32-btn" onClick={handleReset}>Reset</button>
              <button
                type="button"
                className="p32-btn p32-btn-accent"
                onClick={() => setModeLabel((m) => (m === "Beginner" ? "Visually Impaired" : m === "Visually Impaired" ? "Physically Disabled" : m === "Physically Disabled" ? "Normal" : "Beginner"))}
              >
                Mode: {modeLabel}
              </button>
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // DIRECTION B — INSTRUMENT (Precision Studio / Braun-inspired)
  if (activeVariant === "instrument") {
    return (
      <div className="p32-root p32-instrument" data-p32-theme={theme}>
        {switcher}
        <div className="p32-shell p32-shell-instrument">
          <header className="p32-ribbon">
            <div className="p32-ribbon-left">
              <strong style={{ letterSpacing: "0.04em", fontSize: "0.86rem", textTransform: "uppercase" }}>Vocal Chess</strong>
              <span style={{ color: "var(--p-muted)" }}>/</span>
              <span style={{ fontSize: "0.82rem", color: "var(--p-muted)" }}>{modeLabel}</span>
              <span className="p32-turn-pill">{turnWord}</span>
            </div>
            <div className="p32-ribbon-right">
              <WaveBars />
              <span style={{ fontSize: "0.78rem", color: "var(--p-muted)" }}>Mic · Ctrl+M</span>
              <button type="button" className="p32-btn" style={{ padding: "5px 10px" }} onClick={handleUndo}>Undo</button>
              <button type="button" className="p32-btn" style={{ padding: "5px 10px" }} onClick={handleReset}>Reset</button>
            </div>
          </header>

          <main className="p32-stage-instrument">
            <div className="p32-eval-bar-v" title="Sample evaluation: +0.6">
              <div className="p32-eval-fill-w" style={{ height: `${meta.evalWhitePct}%` }} />
            </div>
            <div className="p32-board-col" style={{ width: "auto" }}>
              <div className="p32-player-row">
                <div className="p32-player-meta">
                  <span className="p32-avatar-sq">B</span>
                  <strong>Stockfish 19 · WASM</strong>
                </div>
                <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: "0.82rem", color: "var(--p-muted)" }}>+0.6</span>
              </div>
              <PrototypeBoard game={game} finish={meta.finish} onMove={handleMove} />
              <div className="p32-player-row">
                <div className="p32-player-meta">
                  <span className="p32-avatar-sq">W</span>
                  <strong>You · White</strong>
                </div>
                <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: "0.78rem", color: "var(--p-muted)" }}>d8</span>
              </div>
            </div>
          </main>

          <aside className="p32-sheet-instrument">
            <p className="p32-section-kicker">Notation Sheet</p>
            <MoveLedger game={game} />

            <div className="p32-voice-card">
              <div className="p32-voice-row">
                <span className="p32-section-kicker" style={{ margin: 0 }}>Acoustic Engine</span>
                <span style={{ fontSize: "0.72rem", color: "var(--p-accent)", fontWeight: 700 }}>READY</span>
              </div>
              <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--p-muted)", lineHeight: 1.45 }}>
                Last spoken: “Black plays A six, attacking your bishop.”
              </p>
              <div className="p32-btn-row">
                <button type="button" className="p32-btn">Repeat</button>
                <button type="button" className="p32-btn">Mute</button>
                <button
                  type="button"
                  className="p32-btn p32-btn-accent"
                  onClick={() => setModeLabel((m) => (m === "Beginner" ? "Visually Impaired" : "Beginner"))}
                >
                  Mode
                </button>
              </div>
            </div>

            <div className="p32-voice-card" style={{ marginTop: "auto" }}>
              <span className="p32-section-kicker" style={{ margin: 0 }}>Candidate Lines (MultiPV)</span>
              <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: "0.8rem", display: "flex", flexDirection: "column", gap: 4 }}>
                <div><strong>1.</strong> Ba4 &nbsp;<span style={{ color: "var(--p-accent)" }}>+0.6</span></div>
                <div><strong>2.</strong> Bxc6 &nbsp;<span style={{ color: "var(--p-muted)" }}>+0.3</span></div>
              </div>
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // DIRECTION C — SANCTUARY (Calm Accessibility-First / Tactile Modern)
  return (
    <div className="p32-root p32-sanctuary" data-p32-theme={theme}>
      {switcher}
      <div className="p32-shell p32-shell-sanctuary">
        <header className="p32-sanc-header">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span className="p32-brand-monogram" style={{ margin: 0 }}>♞</span>
            <div>
              <strong style={{ fontSize: "1.02rem" }}>Vocal Chess</strong>
              <div style={{ fontSize: "0.75rem", color: "var(--p-muted)" }}>{modeLabel} · Calm Accessible Studio</div>
            </div>
          </div>
          <span className="p32-turn-pill" style={{ fontSize: "0.78rem", padding: "5px 12px" }}>{turnWord}</span>
        </header>

        <main className="p32-stage-sanctuary">
          <div className="p32-board-col">
            <div className="p32-player-row">
              <div className="p32-player-meta">
                <span className="p32-avatar-sq">AI</span>
                <strong>Computer · Stockfish</strong>
              </div>
              <span style={{ fontSize: "0.82rem", color: "var(--p-muted)" }}>Easy · Relaxed</span>
            </div>
            <PrototypeBoard game={game} finish={meta.finish} onMove={handleMove} />
            <div className="p32-player-row">
              <div className="p32-player-meta">
                <span className="p32-avatar-sq">You</span>
                <strong>Your Turn · White</strong>
              </div>
              <span style={{ fontSize: "0.82rem", color: "var(--p-muted)" }}>Arrow keys supported</span>
            </div>
          </div>
        </main>

        <aside className="p32-dock-sanctuary">
          <button type="button" className="p32-mic-orb p32-mic-orb-lg">
            <span>🎙</span>
            <span>Speak Your Move (Ctrl+M)</span>
          </button>

          <div className="p32-voice-card">
            <span className="p32-section-kicker" style={{ margin: 0 }}>Spoken Coach</span>
            <p style={{ margin: 0, fontSize: "0.94rem", lineHeight: 1.6 }}>
              Your bishop on B five is being asked a question by Black’s pawn on A six. Moving it back to A four keeps the pressure calmly.
            </p>
            <div className="p32-btn-row" style={{ marginTop: 4 }}>
              <button type="button" className="p32-btn p32-btn-lg">Repeat</button>
              <button type="button" className="p32-btn p32-btn-lg">Hint</button>
              <button type="button" className="p32-btn p32-btn-lg">Stop</button>
            </div>
          </div>

          <MoveLedger game={game} />

          <div className="p32-btn-row" style={{ marginTop: "auto" }}>
            <button type="button" className="p32-btn p32-btn-lg" style={{ flex: 1 }} onClick={handleUndo}>Undo</button>
            <button type="button" className="p32-btn p32-btn-lg" style={{ flex: 1 }} onClick={handleReset}>New Game</button>
          </div>
        </aside>
      </div>
    </div>
  );
};

export default PrototypesPage;
