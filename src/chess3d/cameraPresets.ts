// Camera presets, orientation flipping, and adaptive graphics quality detection.

import type { CameraPresetId, CameraPresetSpec, EffectiveQuality, GraphicsQualityTier } from "./types3d";

export const CAMERA_PRESETS: CameraPresetSpec[] = [
  {
    id: "classic",
    label: "3/4 View",
    positionWhite: [0, 8.9, 10.6],
    target: [0, 0.05, 0],
    fov: 37,
  },
  {
    id: "top-down",
    label: "Top-Down",
    positionWhite: [0, 14.8, 0.9],
    target: [0, 0, 0],
    fov: 36,
  },
  {
    id: "low-angle",
    label: "Dramatic",
    positionWhite: [0, 4.9, 11.4],
    target: [0, 0.25, -0.2],
    fov: 39,
  },
  {
    id: "broadcast",
    label: "Diagonal",
    positionWhite: [7.6, 8.3, 8.9],
    target: [0, 0.05, 0],
    fov: 37,
  },
];

export function getCameraPreset(id: CameraPresetId): CameraPresetSpec {
  return CAMERA_PRESETS.find((p) => p.id === id) ?? CAMERA_PRESETS[0];
}

export function getPresetPositionForOrientation(
  id: CameraPresetId,
  orientation: "w" | "b"
): [number, number, number] {
  const [x, y, z] = getCameraPreset(id).positionWhite;
  return orientation === "w" ? [x, y, z] : [-x, y, -z];
}

export function resolveQualityTier(requested: GraphicsQualityTier): EffectiveQuality {
  let tier: "high" | "balanced" | "lite";
  if (requested !== "auto") {
    tier = requested;
  } else {
    const isSmall = typeof window !== "undefined" && window.innerWidth <= 640;
    const cores =
      typeof navigator !== "undefined" && typeof navigator.hardwareConcurrency === "number"
        ? navigator.hardwareConcurrency
        : 4;
    const deviceMem =
      typeof navigator !== "undefined" && "deviceMemory" in navigator
        ? Number((navigator as { deviceMemory?: number }).deviceMemory || 4)
        : 4;
    if (isSmall || cores <= 2 || deviceMem <= 2) {
      tier = "lite";
    } else if (cores <= 4 || deviceMem <= 4) {
      tier = "balanced";
    } else {
      tier = "high";
    }
  }

  if (tier === "lite") {
    return {
      tier,
      dpr: [1, 1],
      shadows: false,
      shadowMapSize: 512,
      environment: false,
      clearcoat: false,
      antialias: true,
    };
  }
  if (tier === "balanced") {
    return {
      tier,
      dpr: [1, 1.5],
      shadows: true,
      shadowMapSize: 1024,
      environment: true,
      clearcoat: true,
      antialias: true,
    };
  }
  return {
    tier,
    dpr: [1, 2],
    shadows: true,
    shadowMapSize: 2048,
    environment: true,
    clearcoat: true,
    antialias: true,
  };
}

/** Converts algebraic square ("e4") to 3D world coords centered around (0, 0, 0). */
export const SQUARE_SIZE = 1;
export const BOARD_HALF = 4; // 8 * 1.0 / 2

export function squareToWorld(square: string): [number, number] {
  const fileIdx = square.charCodeAt(0) - 97; // a=0 .. h=7
  const rankIdx = Number(square[1]) - 1; // 1=0 .. 8=7
  // White sits at +Z looking toward -Z; rank 1 at +3.5, rank 8 at -3.5.
  const x = fileIdx - 3.5;
  const z = 3.5 - rankIdx;
  return [x * SQUARE_SIZE, z * SQUARE_SIZE];
}

export function isDarkSquare(square: string): boolean {
  const fileIdx = square.charCodeAt(0) - 97;
  const rankIdx = Number(square[1]) - 1;
  return (fileIdx + rankIdx) % 2 === 0;
}
