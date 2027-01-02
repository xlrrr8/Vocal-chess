import { Chess } from "chess.js";
import { TIME_CONTROLS, type OnlineRequest, type Room } from "../../src/online/protocol";
import { buildSecurityHeaders, resolveAllowedOrigin, type PagesEnv, type PagesContext } from "./_shared";
import { extractBearerToken } from "./_authAndQuota";

interface OnlineEnv extends PagesEnv {
  ONLINE_MULTIPLAYER_ENABLED?: string;
  ONLINE_ROOM_SECRET?: string;
}
const actions = new Set(["get", "create", "join", "quick", "move", "resign", "draw", "decline", "cancel", "rematch", "history"]);
const codePattern = /^[0-9a-f]{16}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const encoder = new TextEncoder();
// Per-isolate burst defense only; not a global quota. Database creation limits are separate.
const bursts = new Map<string, { start: number; count: number }>();
function acceptBurst(key: string, limit: number) {
  const now = Date.now();
  if (bursts.size >= 4096) {
    for (const [k,v] of bursts) if (now-v.start>=60000) bursts.delete(k);
    if (bursts.size>=4096 && !bursts.has(key)) return false;
  }
  let value = bursts.get(key);
  if (!value || now-value.start>=60000) { value = {start:now,count:0}; bursts.set(key,value); }
  return ++value.count<=limit;
}

class OnlineError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}
export function validateOnlineRequest(input: unknown): OnlineRequest {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new OnlineError(400, "INVALID_REQUEST");
  const i = input as Record<string, unknown>;
  if (typeof i.action !== "string" || !actions.has(i.action)) throw new OnlineError(400, "INVALID_ACTION");
  const action = i.action as OnlineRequest["action"];
  // Construct an allowlisted object; never pass caller-supplied FEN, result, clock, player or SAN.
  if (action === "create" || action === "quick") {
    const control = TIME_CONTROLS.find(c => c.id === i.control);
    if (!control) throw new OnlineError(400, "INVALID_TIME_CONTROL");
    return { action, control: control.id };
  }
  if (action === "history") return { action };
  if (typeof i.code !== "string" || !codePattern.test(i.code)) throw new OnlineError(400, "INVALID_ROOM");
  if (action !== "move") return { action, code: i.code };
  if (!Number.isSafeInteger(i.revision) || Number(i.revision) < 0 ||
      typeof i.from !== "string" || !/^[a-h][1-8]$/.test(i.from) ||
      typeof i.to !== "string" || !/^[a-h][1-8]$/.test(i.to) ||
      (i.promotion !== undefined && (typeof i.promotion !== "string" || !/^[qrbn]$/.test(i.promotion)))) {
    throw new OnlineError(400, "INVALID_MOVE");
  }
  return { action, code: i.code, revision: Number(i.revision), from: i.from, to: i.to, promotion: i.promotion as string | undefined };
}
export function checkedMove(room: Room, move: OnlineRequest) {
  if (room.status !== "active" || !room.yourColor || room.yourColor !== room.turn) throw new OnlineError(409, "NOT_YOUR_TURN");
  if (room.revision !== move.revision) throw new OnlineError(409, "STALE_ROOM");
  const game = new Chess();
  try {
    for (const m of room.moves) game.move({ from: m.from, to: m.to, promotion: m.promotion });
  } catch { throw new OnlineError(503, "INVALID_STORED_GAME"); }
  if (game.fen() !== room.fen || game.turn() !== room.turn || game.isGameOver()) throw new OnlineError(503, "INVALID_STORED_GAME");
  let played;
  try {
    const legal = game.moves({ verbose: true }).find(m => m.from === move.from && m.to === move.to && m.promotion === move.promotion);
    if (!legal) throw new Error("illegal");
    played = game.move({ from: legal.from, to: legal.to, promotion: legal.promotion });
  } catch { throw new OnlineError(422, "ILLEGAL_MOVE"); }
  let result: Room["result"] = null, reason: string | null = null;
  if (game.isCheckmate()) { result = room.turn === "w" ? "1-0" : "0-1"; reason = "checkmate"; }
  else if (game.isStalemate()) { result = "1/2-1/2"; reason = "stalemate"; }
  else if (game.isInsufficientMaterial()) { result = "1/2-1/2"; reason = "insufficient material"; }
  else if (game.isThreefoldRepetition()) { result = "1/2-1/2"; reason = "threefold repetition"; }
  else if (game.isDrawByFiftyMoves()) { result = "1/2-1/2"; reason = "fifty-move rule"; }
  return { action: "move", code: room.code, revision: room.revision, fen: game.fen(),
    move: { from: played.from, to: played.to, promotion: played.promotion, san: played.san }, result, reason };
}

export async function signOnlineBody(secret: string, userId: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(userId + "\n" + body))),
    b => b.toString(16).padStart(2, "0")).join("");
}
function tokenSubject(token: string): string {
  try {
    const raw = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const sub = JSON.parse(atob(raw)).sub;
    if (typeof sub === "string" && uuidPattern.test(sub)) return sub.toLowerCase();
  } catch { /* PostgREST also validates the JWT; this is only the signature binding. */ }
  throw new OnlineError(401, "AUTH_REQUIRED");
}

export async function onRequest({ request, env }: PagesContext<OnlineEnv>): Promise<Response> {
  const origin = resolveAllowedOrigin(request, env);
  const headers = buildSecurityHeaders(origin.allowed ? origin.originHeader : null, crypto.randomUUID());
  const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers });
  if (!origin.allowed) return reply(403, { error: "ORIGIN_DENIED" });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return reply(405, { error: "METHOD_NOT_ALLOWED" });
  if (env.ONLINE_MULTIPLAYER_ENABLED !== "true" || !env.ONLINE_ROOM_SECRET || env.ONLINE_ROOM_SECRET.length < 32 ||
      !env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return reply(503, { error: "ONLINE_NOT_CONFIGURED" });
  const token = extractBearerToken(request);
  if (!token || token.length > 8192) return reply(401, { error: "AUTH_REQUIRED" });
  try {
    const userId = tokenSubject(token);
    const ip = request.headers.get("CF-Connecting-IP");
    if ((ip && !acceptBurst("ip:"+ip, 300)) || !acceptBurst("user:"+userId, 100)) throw new OnlineError(429,"LIMIT_REACHED");
    if (Number(request.headers.get("Content-Length")) > 4096) throw new OnlineError(413, "BODY_TOO_LARGE");
    const reader = request.body?.getReader();
    if (!reader) throw new OnlineError(400, "INVALID_REQUEST");
    let size = 0, raw = "";
    const decoder = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) { await reader.cancel(); throw new OnlineError(413, "BODY_TOO_LARGE"); }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { throw new OnlineError(400, "INVALID_REQUEST"); }
    const input = validateOnlineRequest(parsed);
    const rpc = async (payload: object) => {
      const body = JSON.stringify({ ...payload, issuedAt: Date.now() });
      const sig = await signOnlineBody(env.ONLINE_ROOM_SECRET!, userId, body);
      const r = await fetch(env.SUPABASE_URL!.replace(/\/+$/, "") + "/rest/v1/rpc/vc_online_action", {
        method: "POST", headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY!, Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ p_body: body, p_sig: sig }), signal: AbortSignal.timeout(9000),
      });
      if (!r.ok) throw new OnlineError(r.status === 401 || r.status === 403 ? 401 : 503, r.status === 401 || r.status === 403 ? "AUTH_REQUIRED" : "ONLINE_UNAVAILABLE");
      const data = await r.json() as { error?: string; room?: Room; rooms?: Room[] };
      if (data.error) {
        const status = data.error === "AUTH_REQUIRED" ? 401 : data.error === "ROOM_NOT_FOUND" ? 404 :
          data.error === "LIMIT_REACHED" ? 429 : data.error === "ONLINE_UNAVAILABLE" ? 503 : 409;
        throw new OnlineError(status, data.error);
      }
      return data;
    };
    if (input.action === "move") {
      const current = await rpc({ action: "get", code: input.code });
      if (!current.room) throw new OnlineError(404, "ROOM_NOT_FOUND");
      return reply(200, await rpc(checkedMove(current.room, input)));
    }
    return reply(200, await rpc(input));
  } catch (err) {
    return err instanceof OnlineError ? reply(err.status, { error: err.code }) : reply(503, { error: "ONLINE_UNAVAILABLE" });
  }
}
