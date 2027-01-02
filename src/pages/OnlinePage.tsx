import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Link, useNavigate, useParams } from "react-router-dom";
import AppShell from "../components/AppShell";
import ChessBoard from "../ChessBoard";
import PromotionDialog, { type PromotionPiece } from "../components/PromotionDialog";
import { useAuth } from "../platform/auth/AuthContext";
import { usePreferences } from "../platform/preferences/PreferencesContext";
import { parseVoiceToMove } from "../nlp";
import { resolveRelationalMove } from "../chess/relationalNlp";
import { speak } from "../speech";
import { onlineRequest, inviteLink } from "../online/client";
import { TIME_CONTROLS, type Room, type OnlineRequest, type TimeControl } from "../online/protocol";
import type { TranscriptHandler } from "../App";
import "./online.css";

const ChessBoard3D = lazy(() => import("../chess3d/ChessBoard3D"));
const roomPattern = /^[0-9a-f]{16}$/;
const controlLabel = (id: TimeControl) => {
  const c = TIME_CONTROLS.find(t => t.id === id);
  return c ? `${c.label} · ${c.minutes} min` : id;
};
const clock = (ms: number) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};
const errorText = (e: unknown) => e instanceof Error ? e.message : "Connection interrupted.";
type Props = { register: (handler: TranscriptHandler | null) => void };

export default function OnlinePage({ register }: Props) {
  const { code } = useParams();
  const { session, user } = useAuth();
  const token = session?.mode === "supabase" && user.emailVerified ? session.accessToken : undefined;
  return <AppShell title="Online play" subtitle="Real opponents. Shared board. Your voice." hideHeader>
    {!token ? <section className="online-panel online-auth">
      <h1>Play online</h1><p>Sign in with a verified cloud account to host games, join friends and play timed matches. Offline and guest play are still available.</p>
      <Link className="ds-btn ds-btn-primary" to={"/auth?return=" + encodeURIComponent(code ? "/online/" + code : "/online")}>Sign in or create account</Link>
      <Link className="ds-btn ds-btn-secondary" to="/modes">Play offline</Link>
      {code && <p className="online-muted">Your invitation code: <code>{code}</code></p>}
    </section> : code ? roomPattern.test(code) ?
      <OnlineRoom key={code + user.id} token={token} code={code} register={register} /> :
      <section className="online-panel"><h1>Invalid invitation</h1><Link to="/online">Return to online lobby</Link></section> :
      <OnlineLobby key={user.id} token={token} />}
  </AppShell>;
}

function OnlineLobby({ token }: { token: string }) {
  const navigate = useNavigate();
  const [control, setControl] = useState<TimeControl>("blitz-5");
  const [code, setCode] = useState("");
  const [rooms, setRooms] = useState<Room[]>([]);
  const [rating, setRating] = useState(1200);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    document.title = "Online play | Vocal Chess";
    const abort = new AbortController();
    onlineRequest(token, { action: "history" }, abort.signal).then(data => {
      setRooms(data.rooms || []); setRating(data.rating ?? 1200); setReady(true); setError("");
    }).catch(e => { if (!abort.signal.aborted) setError(errorText(e)); });
    return () => abort.abort();
  }, [token]);
  const start = async (action: "create" | "quick") => {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const data = await onlineRequest(token, { action, control });
      if (data.room) navigate("/online/" + data.room.code);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const joinCode = code.trim().toLowerCase().split("#/online/").pop() || "";
  return <div className="online-lobby">
    <header className="online-heading"><div><h1>Play online</h1><p>Challenge your friends or find a live opponent.</p></div>{ready && <div className="online-rating"><span>Quick match rating</span><strong>{rating}</strong></div>}</header>
    {error && <p className="online-message" role="alert">{error}</p>}
    <section className="online-panel"><h2>Choose your time control</h2>
      <div className="online-controls" role="group" aria-label="Time control">{TIME_CONTROLS.map(t =>
        <button key={t.id} className={"online-time" + (control === t.id ? " selected" : "")}
          aria-pressed={control === t.id} onClick={() => setControl(t.id)}><strong>{t.minutes}<small> min</small></strong><span>{t.label}</span></button>)}</div>
    </section>
    <div className="online-start-grid">
      <section className="online-panel"><h2>Play with friends</h2><p>Create a private room and share the invite. No engine assistance.</p>
        <button disabled={busy || !ready} className="ds-btn ds-btn-primary" onClick={() => void start("create")}>Create private room</button>
        <form className="online-join" onSubmit={e => { e.preventDefault(); if (roomPattern.test(joinCode)) navigate("/online/" + joinCode); }}>
          <label htmlFor="invite-code">Room code or invitation link</label>
          <input id="invite-code" value={code} onChange={e => setCode(e.target.value)} placeholder="Paste invitation" autoComplete="off" />
          <button disabled={!roomPattern.test(joinCode)} className="ds-btn ds-btn-secondary">Open room</button>
        </form>
      </section>
      <section className="online-panel"><h2>Quick match</h2><p>Find another player waiting for the same time control. Completed quick matches update your rating.</p>
        <button disabled={busy || !ready} className="ds-btn ds-btn-primary" onClick={() => void start("quick")}>Find opponent</button>
        <p className="online-muted">If nobody is waiting, you will enter the queue. You can cancel anytime before play begins.</p></section>
    </div>
    <section className="online-panel"><h2>My online games</h2>{!ready ? <p>Connecting to online service…</p> : rooms.length === 0 ? <p>No online games yet.</p> :
      <div className="online-history">{rooms.map(r => <Link key={r.code} to={"/online/" + r.code} className="online-history-row">
        <span><strong>{r.whiteName} vs {r.blackName || "Waiting for opponent"}</strong><small>{controlLabel(r.control)} · {r.kind === "quick" ? "Rated" : "Friendly"}</small></span>
        <span>{r.result || r.status}</span><span>Open →</span></Link>)}</div>}</section>
  </div>;
}

function OnlineRoom({ token, code, register }: Props & { token: string; code: string }) {
  const navigate = useNavigate();
  const { prefs } = usePreferences();
  const [room, setRoom] = useState<Room | null>(null);
  const [receivedAt, setReceivedAt] = useState(0);
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [connection, setConnection] = useState("Connecting");
  const [promotion, setPromotion] = useState<{ from: string; to: string; revision: number } | null>(null);
  const [view, setView] = useState<"2d"|"3d">(prefs.appearance.boardViewMode);
  const [full, setFull] = useState(false);
  const requestInFlight = useRef(false);
  const pollAbort = useRef<AbortController | null>(null);
  const mutation = useRef(false);
  const latest = useRef<Room | null>(null);
  const lastSpoken = useRef(-1);
  const alive = useRef(true);
  const accept = useCallback((r: Room) => {
    if (r.code !== code || (latest.current && r.revision < latest.current.revision)) return;
    const previous = latest.current;
    latest.current = r;
    setRoom(r); const time = performance.now(); setReceivedAt(time); setNow(time);
    setConnection("Connected");
    if (!previous) setError("");
    if (previous && r.yourColor && r.revision !== lastSpoken.current) {
      if (r.status === "finished") speak(`Game ended. ${r.result}. ${r.reason || ""}.`);
      else if (r.moves.length > previous.moves.length) speak(`${r.moves[r.moves.length-1].san}. ${r.turn === r.yourColor ? "Your turn." : "Opponent’s turn."}`);
      else if (previous.status === "waiting" && r.status === "active") speak("Opponent joined. Game started.");
      lastSpoken.current = r.revision;
    }
  }, [code]);
  useEffect(() => {
    alive.current = true;
    document.title = "Online game | Vocal Chess";
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (!requestInFlight.current && !mutation.current) {
        requestInFlight.current = true;
        const currentPoll = new AbortController();
        pollAbort.current = currentPoll;
        try {
          const d = await onlineRequest(token, { action: "get", code }, AbortSignal.any([controller.signal,currentPoll.signal]));
          if (!controller.signal.aborted && !currentPoll.signal.aborted && !mutation.current && d.room) accept(d.room);
        } catch (e) { if (!controller.signal.aborted && !currentPoll.signal.aborted) { setConnection("Reconnecting"); if (!latest.current) setError(errorText(e)); } }
        finally { requestInFlight.current = false; pollAbort.current = null; }
      }
      if (!controller.signal.aborted && latest.current?.status !== "canceled" && !latest.current?.rematchCode) timer = setTimeout(poll, document.hidden ? 10000 : latest.current?.status === "active" ? 1800 : latest.current?.status === "finished" ? 7000 : 3500);
    };
    void poll();
    const tick = setInterval(() => setNow(performance.now()), 200);
    return () => { alive.current = false; controller.abort(); clearTimeout(timer); clearInterval(tick); };
  }, [token, code, accept]);
  const act = useCallback(async (request: OnlineRequest) => {
    if (mutation.current) return;
    mutation.current = true; pollAbort.current?.abort(); setBusy(true); setError("");
    try {
      // A poll started earlier must never overwrite a newer mutation response.
      while (requestInFlight.current && alive.current) await new Promise(resolve => setTimeout(resolve, 30));
      if (!alive.current) return;
      const d = await onlineRequest(token, { ...request, code });
      if (alive.current && d.room) accept(d.room);
    } catch (e) { if (alive.current) setError(errorText(e)); }
    finally { mutation.current = false; if (alive.current) setBusy(false); }
  }, [token, code, accept]);
  const board = useMemo(() => room ? new Chess(room.fen) : null, [room?.fen]);
  const myTurn = !!room && room.status === "active" && room.yourColor === room.turn;
  const submitMove = useCallback((from: string, to: string, promote?: PromotionPiece) => {
    const r = latest.current;
    if (!r || r.status !== "active" || r.yourColor !== r.turn || mutation.current) { setError("Wait for your turn."); return; }
    const legal = new Chess(r.fen).moves({ verbose: true }).filter(m => m.from === from && m.to === to);
    if (!legal.length) { setError("That move is not legal."); return; }
    if (legal.some(m => m.promotion) && !promote) { setPromotion({ from, to, revision: r.revision }); return; }
    void act({ action: "move", from, to, promotion: promote, revision: r.revision });
  }, [act]);
  useEffect(() => {
    register((transcript) => {
      const r = latest.current;
      if (!r || r.status !== "active" || !r.yourColor) return;
      if (r.turn !== r.yourColor) { speak("It is not your turn."); return; }
      const game = new Chess(r.fen);
      const result = parseVoiceToMove(transcript, game);
      const resolved = result.action === "move" ? result.parsedMove : resolveRelationalMove(transcript, game);
      if (resolved && "from" in resolved) submitMove(resolved.from, resolved.to, resolved.promotion as PromotionPiece | undefined);
      else if (resolved && "kind" in resolved && resolved.kind === "single") submitMove(resolved.moves[0].from, resolved.moves[0].to, resolved.moves[0].promotion as PromotionPiece | undefined);
      else speak("Please specify a legal move, such as knight to f3. Coaching and undo are disabled online.");
    });
    return () => register(null);
  }, [register, submitMove]);
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);
  useEffect(() => {
    if (promotion && room?.revision !== promotion.revision) setPromotion(null);
  }, [promotion, room?.revision]);
  if (!room || !board) return <section className="online-panel"><Link to="/online">← Lobby</Link><h1>{connection}</h1>{error && <p role="alert">{error}</p>}</section>;
  const offset = Math.max(0, now-receivedAt);
  const remaining = (side: "w"|"b") => (side === "w" ? room.whiteMs : room.blackMs) - (room.status === "active" && room.turn === side ? offset : 0);
  const last = room.moves.at(-1);
  const orientation = room.yourColor || "w";
  const opposite = orientation === "w" ? "b" : "w";
  const player = (side: "w"|"b") => <div className={"online-player"+(room.status === "active" && room.turn===side?" ticking":"")}>
    <span><strong>{(side === "w" ? room.whiteName : room.blackName) || "Waiting for opponent"}</strong><small>{side === "w" ? "White" : "Black"}{room.yourColor===side?" · You":""}</small></span><span className="online-clock" aria-label={`${side === "w" ? "White" : "Black"} time remaining`}>{clock(remaining(side))}</span>
  </div>;
  const checkedSquare = board.isCheck() ? board.board().flat().find(p => p?.type === "k" && p.color === board.turn())?.square || null : null;
  const boardProps = { fen: room.fen, onMove: submitMove, orientation, lastMoveSquares: last || null, checkedSquare,
    animations: prefs.appearance.animations, showCoordinates: prefs.appearance.showCoordinates,
    showLastMove: prefs.appearance.lastMoveHighlight, showLegalMoves: myTurn, pieceStyle: prefs.appearance.pieceStyle };
  const copy = async () => { try { await navigator.clipboard.writeText(inviteLink(code)); setError("Invitation copied."); } catch { setError("Copy the invitation link shown below."); } };
  return <div className={"online-room"+(full?" online-full":"")}>
    <header className="online-room-header"><div><Link to="/online">← Lobby</Link><h1>{controlLabel(room.control)}</h1><span>{room.kind === "quick" ? "Rated quick match" : "Private game"} · {connection}{!room.yourColor && " · Spectating"}</span></div>
      <div className="online-actions"><button className="ds-btn ds-btn-secondary ds-btn-sm" onClick={() => setView(view==="2d"?"3d":"2d")}>{view==="2d"?"3D board":"2D board"}</button>
        <button className="ds-btn ds-btn-secondary ds-btn-sm" onClick={() => setFull(!full)}>{full?"Exit fullscreen":"Fullscreen"}</button></div></header>
    <div className="online-match-grid">
      <div className="online-stage">{player(opposite)}
        <div className="online-board" data-view={view}>{view === "3d" ? <Suspense fallback={<p>Loading 3D board…</p>}>
          <ChessBoard3D {...boardProps} boardTheme={prefs.appearance.boardTheme} cameraPreset={prefs.appearance.cameraPreset}
            quality={prefs.appearance.graphicsQuality} onWebGLFallback={() => setView("2d")} />
        </Suspense> : <ChessBoard {...boardProps} />}</div>{player(orientation)}
      </div>
      <aside className="online-panel online-game-tools">
        <h2 role="status">{room.status==="waiting" ? "Waiting for opponent" : room.status==="finished" ? `${room.result} · ${room.reason}` : room.status==="canceled" ? "Room closed" : myTurn?"Your turn":room.yourColor?"Opponent’s turn":`${room.turn==="w"?"White":"Black"} to move`}</h2>
        {error && <p className="online-message" role="status">{error}</p>}
        {room.status==="waiting" && room.kind==="private" && <><label htmlFor="room-link">Invitation link</label><input id="room-link" readOnly value={inviteLink(code)} onFocus={e => e.target.select()} /><button className="ds-btn ds-btn-primary" onClick={() => void copy()}>Copy invite</button><p>Room code: <code>{code}</code></p>{!room.yourColor && <button disabled={busy} className="ds-btn ds-btn-primary" onClick={() => void act({action:"join"})}>Join as Black</button>}</>}
        {room.status==="waiting" && room.yourColor && <button disabled={busy} className="ds-btn ds-btn-secondary" onClick={() => void act({action:"cancel"})}>Cancel room</button>}
        {room.status==="active" && room.yourColor && <><div className="online-actions">
          <button disabled={busy || room.drawOffer===room.yourColor} className="ds-btn ds-btn-secondary" onClick={() => void act({action:"draw"})}>{room.drawOffer && room.drawOffer!==room.yourColor?"Accept draw":room.drawOffer?"Draw offered":"Offer draw"}</button>
          {room.drawOffer && room.drawOffer!==room.yourColor && <button disabled={busy} className="ds-btn ds-btn-secondary" onClick={() => void act({action:"decline"})}>Decline</button>}
          <button disabled={busy} className="ds-btn ds-btn-secondary" onClick={() => { if (window.confirm("Resign this game?")) void act({action:"resign"}); }}>Resign</button>
        </div><p className="online-muted">Voice: say “knight to f3” or “e2 e4”. Engine and AI coaching are disabled here.</p></>}
        {room.status==="finished" && room.yourColor && (room.rematchCode ? <button className="ds-btn ds-btn-primary" onClick={() => navigate("/online/"+room.rematchCode)}>Open rematch</button> : <button disabled={busy || room.rematchOffer===room.yourColor} className="ds-btn ds-btn-primary" onClick={() => void act({action:"rematch"})}>{room.rematchOffer===room.yourColor?"Rematch requested":room.rematchOffer?"Accept rematch":"Request rematch"}</button>)}
        <h3>Moves</h3><ol className="online-moves">{room.moves.filter((_,i) => i%2===0).map((m,i)=><li key={i}><span>{m.san}</span><span>{room.moves[i*2+1]?.san || "—"}</span></li>)}</ol>
      </aside>
    </div>
    {promotion && <PromotionDialog open color={room.yourColor || "w"} from={promotion.from} to={promotion.to} onCancel={() => setPromotion(null)} onSelect={piece => {setPromotion(null);submitMove(promotion.from,promotion.to,piece);}} />}
  </div>;
}
