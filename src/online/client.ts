import type { OnlineRequest, Room } from "./protocol";
export interface OnlineReply { room?: Room; rooms?: Room[]; rating?: number }
const messages: Record<string,string> = {
  ONLINE_NOT_CONFIGURED: "Online multiplayer is not enabled on this deployment yet.",
  ONLINE_UNAVAILABLE: "Connection interrupted. Retrying does not stop either clock.",
  AUTH_REQUIRED: "Sign in again with a verified cloud account.",
  STALE_ROOM: "The board changed. Please try your move again.",
  ILLEGAL_MOVE: "That move is not legal.",
  INVALID_MOVE: "Choose a legal move and promotion piece.",
  NOT_YOUR_TURN: "It is not your turn.",
  NOT_A_PLAYER: "You are watching this game.",
  ROOM_NOT_FOUND: "Room not found. Check the invitation code.",
  ROOM_NOT_JOINABLE: "This room is full or no longer waiting.",
  ROOM_NOT_ACTIVE: "The game is no longer active.",
  ACTIVE_ROOM_EXISTS: "You already have a game or waiting room. Open it from your online history.",
  LIMIT_REACHED: "Room creation limit reached. Try again tomorrow.",
};
export async function onlineRequest(token: string, request: OnlineRequest, signal?: AbortSignal): Promise<OnlineReply> {
  const res = await fetch("/api/online", {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(request), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(16000)]) : AbortSignal.timeout(16000), cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(messages[data.error] || "Online service unavailable. Try again.");
  return data as OnlineReply;
}
export const inviteLink = (code: string) => window.location.origin + window.location.pathname + "#/online/" + code;
