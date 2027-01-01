// Shared cached procedural 3D geometries for all 7 distinct Vocal Chess piece styles.
// Every piece rests accurately on y = 0 and fits comfortably inside a 1x1 square tile.
// Built once and shared across all 32 pieces for low memory & fast GPU rendering.

import * as THREE from "three";
import type { PieceStyleId } from "../platform/preferences/preferencesStore";
import type { PieceType } from "../chess/pieceStyles";

export interface PiecePartSpec {
  geometry: THREE.BufferGeometry;
  role: "body" | "accent" | "felt";
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
}

const assemblyCache = new Map<string, PiecePartSpec[]>();

function makeLathe(points: Array<[number, number]>, segments: number): THREE.LatheGeometry {
  const vecs = points.map(([r, y]) => new THREE.Vector2(Math.max(0.002, r), y));
  const geo = new THREE.LatheGeometry(vecs, segments);
  geo.computeVertexNormals();
  return geo;
}

/** Shared sculpted horse head profile used for Staunton / Wooden / Royal / Accessible knights. */
function makeKnightHeadGeometry(bevelSize = 0.032, depth = 0.22): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.22, 0.0);
  s.quadraticCurveTo(-0.24, 0.28, -0.14, 0.56);
  // Forelock / ear
  s.lineTo(-0.18, 0.72);
  s.lineTo(-0.07, 0.68);
  // Forehead -> snout
  s.quadraticCurveTo(0.06, 0.66, 0.26, 0.50);
  s.lineTo(0.28, 0.42);
  s.quadraticCurveTo(0.18, 0.36, 0.08, 0.38);
  // Jawline -> chest
  s.quadraticCurveTo(0.02, 0.28, 0.14, 0.16);
  s.quadraticCurveTo(0.20, 0.06, 0.16, 0.0);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 3,
    curveSegments: 12,
  });
  // Center along Z axis and rotate so snout faces forward (-Z for White, +Z flipped by piece rotation)
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function makeKnightManeGeometry(depth = 0.09): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.22, 0.06);
  s.quadraticCurveTo(-0.29, 0.34, -0.21, 0.60);
  s.lineTo(-0.14, 0.66);
  s.lineTo(-0.12, 0.56);
  s.quadraticCurveTo(-0.19, 0.34, -0.14, 0.08);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function makeKingCross(yCenter: number, scale = 1): PiecePartSpec[] {
  const vBar = new THREE.BoxGeometry(0.062 * scale, 0.21 * scale, 0.056 * scale);
  const hBar = new THREE.BoxGeometry(0.16 * scale, 0.058 * scale, 0.056 * scale);
  return [
    { geometry: vBar, role: "accent", position: [0, yCenter, 0] },
    { geometry: hBar, role: "accent", position: [0, yCenter + 0.03 * scale, 0] },
  ];
}

function makeRookBattlements(yTop: number, radius: number, segments = 8, count = 6): PiecePartSpec[] {
  const merlon = new THREE.BoxGeometry(0.095, 0.13, 0.07);
  const specs: PiecePartSpec[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    specs.push({
      geometry: merlon,
      role: "body",
      position: [Math.cos(a) * radius, yTop + 0.06, Math.sin(a) * radius],
      rotation: [0, -a + Math.PI / 2, 0],
    });
  }
  void segments;
  return specs;
}

function makeQueenPearls(yTop: number, radius: number, count = 8): PiecePartSpec[] {
  const sphere = new THREE.SphereGeometry(0.036, 12, 10);
  const specs: PiecePartSpec[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    specs.push({
      geometry: sphere,
      role: "accent",
      position: [Math.cos(a) * radius, yTop, Math.sin(a) * radius],
    });
  }
  return specs;
}

function buildBaseFelt(radius: number): PiecePartSpec {
  const r = Math.max(0.18, radius - 0.04);
  return {
    geometry: new THREE.CylinderGeometry(r, r, 0.016, 24),
    role: "felt",
    position: [0, 0.008, 0],
  };
}

function buildStauntonAssembly(
  type: PieceType,
  opts: { segments: number; heightScale: number; accentBands: boolean; slim?: boolean }
): PiecePartSpec[] {
  const seg = opts.segments;
  const hs = opts.heightScale;
  const w = opts.slim ? 0.9 : 1.0;
  const parts: PiecePartSpec[] = [];

  if (type === "p") {
    parts.push(buildBaseFelt(0.28 * w));
    parts.push({
      geometry: makeLathe(
        [
          [0.01, 0.02], [0.29 * w, 0.02], [0.3 * w, 0.09], [0.24 * w, 0.14],
          [0.21 * w, 0.19], [0.16 * w, 0.25], [0.11 * w, 0.48 * hs],
          [0.16 * w, 0.54 * hs], [0.11 * w, 0.59 * hs], [0.15 * w, 0.67 * hs],
          [0.16 * w, 0.77 * hs], [0.10 * w, 0.87 * hs], [0.005, 0.90 * hs],
        ],
        seg
      ),
      role: "body",
    });
    if (opts.accentBands) {
      parts.push({
        geometry: new THREE.TorusGeometry(0.15 * w, 0.024, 10, seg),
        role: "accent",
        position: [0, 0.54 * hs, 0],
        rotation: [Math.PI / 2, 0, 0],
      });
    }
    return parts;
  }

  if (type === "r") {
    parts.push(buildBaseFelt(0.32 * w));
    parts.push({
      geometry: makeLathe(
        [
          [0.01, 0.02], [0.33 * w, 0.02], [0.34 * w, 0.10], [0.28 * w, 0.16],
          [0.25 * w, 0.22], [0.20 * w, 0.30], [0.18 * w, 0.66 * hs],
          [0.24 * w, 0.73 * hs], [0.25 * w, 0.88 * hs], [0.16 * w, 0.88 * hs],
          [0.15 * w, 0.80 * hs], [0.01, 0.80 * hs],
        ],
        seg
      ),
      role: "body",
    });
    parts.push(...makeRookBattlements(0.86 * hs, 0.205 * w, seg, seg <= 8 ? 4 : 6));
    if (opts.accentBands) {
      parts.push({
        geometry: new THREE.TorusGeometry(0.24 * w, 0.024, 10, seg),
        role: "accent",
        position: [0, 0.73 * hs, 0],
        rotation: [Math.PI / 2, 0, 0],
      });
    }
    return parts;
  }

  if (type === "n") {
    parts.push(buildBaseFelt(0.32 * w));
    parts.push({
      geometry: makeLathe(
        [
          [0.01, 0.02], [0.33 * w, 0.02], [0.34 * w, 0.11], [0.28 * w, 0.17],
          [0.24 * w, 0.25], [0.20 * w, 0.32], [0.01, 0.32],
        ],
        seg
      ),
      role: "body",
    });
    parts.push({
      geometry: makeKnightHeadGeometry(0.032, 0.21 * w),
      role: "body",
      position: [0, 0.28, -0.02],
      scale: [w, 1.02 * hs, 1.02 * hs],
    });
    parts.push({
      geometry: makeKnightManeGeometry(0.095 * w),
      role: "accent",
      position: [0, 0.28, -0.02],
      scale: [w, 1.02 * hs, 1.02 * hs],
    });
    if (opts.accentBands) {
      parts.push({
        geometry: new THREE.TorusGeometry(0.24 * w, 0.024, 10, seg),
        role: "accent",
        position: [0, 0.24, 0],
        rotation: [Math.PI / 2, 0, 0],
      });
    }
    return parts;
  }

  if (type === "b") {
    parts.push(buildBaseFelt(0.31 * w));
    parts.push({
      geometry: makeLathe(
        [
          [0.01, 0.02], [0.32 * w, 0.02], [0.33 * w, 0.10], [0.26 * w, 0.16],
          [0.22 * w, 0.23], [0.16 * w, 0.31], [0.11 * w, 0.62 * hs],
          [0.20 * w, 0.69 * hs], [0.13 * w, 0.74 * hs], [0.19 * w, 0.88 * hs],
          [0.14 * w, 1.03 * hs], [0.04 * w, 1.14 * hs], [0.055 * w, 1.20 * hs],
          [0.005, 1.24 * hs],
        ],
        seg
      ),
      role: "body",
    });
    if (opts.accentBands) {
      parts.push({
        geometry: new THREE.TorusGeometry(0.19 * w, 0.024, 10, seg),
        role: "accent",
        position: [0, 0.69 * hs, 0],
        rotation: [Math.PI / 2, 0, 0],
      });
    }
    parts.push({
      geometry: new THREE.SphereGeometry(0.052, 12, 10),
      role: "accent",
      position: [0, 1.23 * hs, 0],
    });
    return parts;
  }

  if (type === "q") {
    parts.push(buildBaseFelt(0.34 * w));
    parts.push({
      geometry: makeLathe(
        [
          [0.01, 0.02], [0.35 * w, 0.02], [0.36 * w, 0.11], [0.29 * w, 0.18],
          [0.25 * w, 0.26], [0.18 * w, 0.34], [0.12 * w, 0.72 * hs],
          [0.23 * w, 0.81 * hs], [0.15 * w, 0.87 * hs], [0.25 * w, 1.12 * hs],
          [0.23 * w, 1.18 * hs], [0.13 * w, 1.16 * hs], [0.08 * w, 1.27 * hs],
          [0.005, 1.32 * hs],
        ],
        seg
      ),
      role: "body",
    });
    parts.push(...makeQueenPearls(1.20 * hs, 0.22 * w, seg <= 8 ? 6 : 8));
    parts.push({
      geometry: new THREE.SphereGeometry(0.068, 14, 12),
      role: "accent",
      position: [0, 1.34 * hs, 0],
    });
    if (opts.accentBands) {
      parts.push({
        geometry: new THREE.TorusGeometry(0.22 * w, 0.025, 10, seg),
        role: "accent",
        position: [0, 0.81 * hs, 0],
        rotation: [Math.PI / 2, 0, 0],
      });
    }
    return parts;
  }

  // King
  parts.push(buildBaseFelt(0.35 * w));
  parts.push({
    geometry: makeLathe(
      [
        [0.01, 0.02], [0.36 * w, 0.02], [0.37 * w, 0.12], [0.30 * w, 0.19],
        [0.26 * w, 0.28], [0.19 * w, 0.36], [0.13 * w, 0.78 * hs],
        [0.24 * w, 0.88 * hs], [0.16 * w, 0.94 * hs], [0.24 * w, 1.16 * hs],
        [0.21 * w, 1.27 * hs], [0.10 * w, 1.33 * hs], [0.005, 1.36 * hs],
      ],
      seg
    ),
    role: "body",
  });
  if (opts.accentBands) {
    parts.push({
      geometry: new THREE.TorusGeometry(0.23 * w, 0.026, 10, seg),
      role: "accent",
      position: [0, 0.88 * hs, 0],
      rotation: [Math.PI / 2, 0, 0],
    });
  }
  parts.push(...makeKingCross(1.44 * hs, 1.0));
  return parts;
}

function buildMinimalistAssembly(type: PieceType): PiecePartSpec[] {
  const parts: PiecePartSpec[] = [buildBaseFelt(0.28)];
  const h: Record<PieceType, number> = { p: 0.62, r: 0.78, n: 0.82, b: 0.94, q: 1.12, k: 1.28 };
  const bodyH = h[type];

  parts.push({
    geometry: new THREE.CylinderGeometry(type === "p" ? 0.13 : 0.17, 0.27, bodyH, 28),
    role: "body",
    position: [0, 0.02 + bodyH / 2, 0],
  });

  if (type === "p") {
    parts.push({ geometry: new THREE.SphereGeometry(0.145, 22, 16), role: "body", position: [0, 0.76, 0] });
  } else if (type === "r") {
    parts.push({ geometry: new THREE.CylinderGeometry(0.21, 0.21, 0.14, 24), role: "accent", position: [0, bodyH + 0.06, 0] });
  } else if (type === "n") {
    parts.push({
      geometry: new THREE.BoxGeometry(0.17, 0.34, 0.32),
      role: "accent",
      position: [0, bodyH - 0.08, 0.08],
      rotation: [-0.36, 0, 0],
    });
  } else if (type === "b") {
    parts.push({ geometry: new THREE.ConeGeometry(0.17, 0.32, 24), role: "accent", position: [0, bodyH + 0.17, 0] });
  } else if (type === "q") {
    parts.push({ geometry: new THREE.TorusGeometry(0.18, 0.036, 12, 28), role: "accent", position: [0, bodyH + 0.03, 0], rotation: [Math.PI / 2, 0, 0] });
    parts.push({ geometry: new THREE.SphereGeometry(0.085, 18, 14), role: "accent", position: [0, bodyH + 0.13, 0] });
  } else {
    parts.push({ geometry: new THREE.CylinderGeometry(0.20, 0.17, 0.10, 24), role: "accent", position: [0, bodyH + 0.05, 0] });
    parts.push(...makeKingCross(bodyH + 0.21, 0.92));
  }
  return parts;
}

function buildModernAssembly(type: PieceType): PiecePartSpec[] {
  const parts: PiecePartSpec[] = [buildBaseFelt(0.30)];
  const h: Record<PieceType, number> = { p: 0.58, r: 0.80, n: 0.88, b: 0.98, q: 1.15, k: 1.32 };
  const bodyH = h[type];

  // Chamfered 12-sided brushed metallic pillar with floating glowing accent halo
  parts.push({
    geometry: new THREE.CylinderGeometry(type === "k" ? 0.16 : 0.13, 0.29, bodyH, 12),
    role: "body",
    position: [0, 0.02 + bodyH / 2, 0],
  });
  parts.push({
    geometry: new THREE.TorusGeometry(0.20, 0.025, 10, 24),
    role: "accent",
    position: [0, bodyH * 0.52, 0],
    rotation: [Math.PI / 2, 0, 0],
  });

  if (type === "p") {
    parts.push({ geometry: new THREE.OctahedronGeometry(0.14, 1), role: "accent", position: [0, bodyH + 0.13, 0] });
  } else if (type === "r") {
    parts.push({ geometry: new THREE.BoxGeometry(0.32, 0.16, 0.32), role: "body", position: [0, bodyH + 0.07, 0] });
  } else if (type === "n") {
    parts.push({ geometry: makeKnightHeadGeometry(0.022, 0.17), role: "body", position: [0, 0.34, -0.02] });
  } else if (type === "b") {
    parts.push({ geometry: new THREE.OctahedronGeometry(0.18, 0), role: "accent", position: [0, bodyH + 0.16, 0], scale: [0.85, 1.35, 0.85] });
  } else if (type === "q") {
    parts.push({ geometry: new THREE.TorusGeometry(0.21, 0.04, 10, 12), role: "accent", position: [0, bodyH + 0.06, 0], rotation: [Math.PI / 2, 0, 0] });
    parts.push({ geometry: new THREE.OctahedronGeometry(0.11, 0), role: "accent", position: [0, bodyH + 0.18, 0] });
  } else {
    parts.push({ geometry: new THREE.BoxGeometry(0.26, 0.08, 0.26), role: "accent", position: [0, bodyH + 0.04, 0] });
    parts.push(...makeKingCross(bodyH + 0.19, 0.95));
  }
  return parts;
}

export function getPieceAssembly(style: PieceStyleId, type: PieceType): PiecePartSpec[] {
  const key = `${style}:${type}`;
  const existing = assemblyCache.get(key);
  if (existing) return existing;

  let parts: PiecePartSpec[];
  switch (style) {
    case "minimalist":
      parts = buildMinimalistAssembly(type);
      break;
    case "modern":
      parts = buildModernAssembly(type);
      break;
    case "medieval":
      parts = buildStauntonAssembly(type, { segments: 8, heightScale: 0.96, accentBands: true });
      break;
    case "royal":
      parts = buildStauntonAssembly(type, { segments: 24, heightScale: 1.07, accentBands: true });
      break;
    case "wooden":
      parts = buildStauntonAssembly(type, { segments: 24, heightScale: 1.0, accentBands: false });
      break;
    case "accessible":
      parts = buildStauntonAssembly(type, { segments: 20, heightScale: 1.02, accentBands: true, slim: false });
      break;
    case "classic-staunton":
    default:
      parts = buildStauntonAssembly(type, { segments: 24, heightScale: 1.0, accentBands: false });
      break;
  }

  assemblyCache.set(key, parts);
  return parts;
}

export function disposePieceGeometries(): void {
  const disposed = new Set<THREE.BufferGeometry>();
  for (const list of assemblyCache.values()) {
    for (const part of list) {
      if (!disposed.has(part.geometry)) {
        part.geometry.dispose();
        disposed.add(part.geometry);
      }
    }
  }
  assemblyCache.clear();
}
