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

/**
 * Fit the board frame and the tallest piece into a perspective viewport.
 * Solve the frustum inequality for each corner rather than using fixed
 * distances or guessing from aspect-ratio breakpoints. This also works for
 * very narrow portrait canvases and each rotated camera preset.
 */
export function getFittedCameraPreset(
  id: CameraPresetId,
  orientation: "w" | "b",
  aspect: number
): { position: [number, number, number]; target: [number, number, number]; distance: number; fov: number } {
  type Vec = [number, number, number];
  const spec = getCameraPreset(id);
  const pos = getPresetPositionForOrientation(id, orientation);
  const target: Vec = orientation === "w" ? [...spec.target] : [-spec.target[0], spec.target[1], -spec.target[2]];
  const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a: Vec): Vec => { const length = Math.hypot(...a) || 1; return [a[0] / length, a[1] / length, a[2] / length]; };
  const back = unit([pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]]);
  const right = unit(cross([0, 1, 0], back));
  const up = cross(back, right);
  const vertical = Math.tan(spec.fov * Math.PI / 360) * 0.90;
  const horizontal = vertical * Math.max(0.05, Number.isFinite(aspect) ? aspect : 1);
  let distance = 6;
  // 9.33-unit pedestal (BoardFrame3D), and 8x8 board with 1.8-unit piece clearance.
  for (const [half, yMin, yMax] of [[4.665, -0.62, 0.04], [4.0, 0, 1.8]]) {
    for (const x of [-half, half]) for (const y of [yMin, yMax]) for (const z of [-half, half]) {
      const relative: Vec = [x - target[0], y - target[1], z - target[2]];
      distance = Math.max(distance, dot(relative, back) + Math.max(
        Math.abs(dot(relative, right)) / horizontal,
        Math.abs(dot(relative, up)) / vertical,
        0.25
      ));
    }
  }
  return {
    position: [target[0] + back[0] * distance, target[1] + back[1] * distance, target[2] + back[2] * distance],
    target, distance, fov: spec.fov,
  };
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

