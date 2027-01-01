// Shared types for the lazy-loaded Vocal Chess 3D Engine.
// Keeps React/R3F completely decoupled from chess.js game state & UI chrome.

import type { Move } from "chess.js";
import type { BoardThemeId, PieceStyleId } from "../platform/preferences/preferencesStore";

export type ViewMode = "2d" | "3d";

export type CameraPresetId = "classic" | "top-down" | "low-angle" | "broadcast";

export type GraphicsQualityTier = "auto" | "high" | "balanced" | "lite";

export interface EffectiveQuality {
  tier: "high" | "balanced" | "lite";
  dpr: [number, number];
  shadows: boolean;
  shadowMapSize: number;
  environment: boolean;
  clearcoat: boolean;
  antialias: boolean;
}

export interface CameraPresetSpec {
  id: CameraPresetId;
  label: string;
  positionWhite: [number, number, number];
  target: [number, number, number];
  fov: number;
}

export interface ChessBoard3DProps {
  fen: string;
  onMove: (from: string, to: string) => void;
  lastMoveSquares: { from: string; to: string } | null;
  checkedSquare: string | null;
  motionMove?: Move | null;
  animations?: boolean;
  showCoordinates?: boolean;
  showLastMove?: boolean;
  showLegalMoves?: boolean;
  hintMove?: Move | null;
  boardTheme: BoardThemeId;
  pieceStyle: PieceStyleId;
  orientation: "w" | "b";
  cameraPreset: CameraPresetId;
  quality: GraphicsQualityTier;
  onWebGLFallback?: (reason: string) => void;
}
