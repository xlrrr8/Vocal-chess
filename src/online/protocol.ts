export const TIME_CONTROLS = [
  { id: "bullet-1", label: "Bullet", minutes: 1 },
  { id: "blitz-3", label: "Blitz", minutes: 3 },
  { id: "blitz-5", label: "Blitz", minutes: 5 },
  { id: "rapid-10", label: "Rapid", minutes: 10 },
  { id: "rapid-15", label: "Rapid", minutes: 15 },
  { id: "classical-30", label: "Classical", minutes: 30 },
] as const;
export type TimeControl = typeof TIME_CONTROLS[number]["id"];
export type Color = "w" | "b";
export type OnlineMove = { from: string; to: string; promotion?: "q" | "r" | "b" | "n"; san: string };
export interface Room {
  code: string; control: TimeControl; kind: "private" | "quick";
  status: "waiting" | "active" | "finished" | "canceled";
  whiteName: string; blackName: string | null; yourColor: Color | null;
  fen: string; moves: OnlineMove[]; turn: Color; revision: number;
  whiteMs: number; blackMs: number; result: "1-0" | "0-1" | "1/2-1/2" | null;
  reason: string | null; drawOffer: Color | null; rematchOffer: Color | null; rematchCode: string | null;
}
export type RoomAction = "get" | "create" | "join" | "quick" | "move" | "resign" | "draw" | "decline" | "cancel" | "rematch" | "history";
export interface OnlineRequest {
  action: RoomAction; code?: string; control?: TimeControl; revision?: number;
  from?: string; to?: string; promotion?: string;
}
