// Cached PBR material factories for all 7 Board Themes & 7 Piece Styles.
// Combines realistic wood, veined marble, slate, felt, brushed metal, and glass-inspired clearcoat.

import * as THREE from "three";
import type { BoardThemeId, PieceStyleId } from "../platform/preferences/preferencesStore";
import { getPbrTextures } from "./textures3d";

export interface BoardMaterialBundle {
  lightSquare: THREE.MeshPhysicalMaterial;
  darkSquare: THREE.MeshPhysicalMaterial;
  frame: THREE.MeshPhysicalMaterial;
  trim: THREE.MeshStandardMaterial;
  coordColor: string;
}

export interface PieceMaterialBundle {
  body: THREE.MeshPhysicalMaterial;
  accent: THREE.MeshStandardMaterial;
  felt: THREE.MeshStandardMaterial;
}

const boardMatCache = new Map<string, BoardMaterialBundle>();
const pieceMatCache = new Map<string, PieceMaterialBundle>();

export function getBoardMaterials(themeId: BoardThemeId, clearcoat: boolean): BoardMaterialBundle {
  const key = `${themeId}:${clearcoat ? "cc" : "flat"}`;
  const existing = boardMatCache.get(key);
  if (existing) return existing;

  const cc = clearcoat ? 0.55 : 0;
  let bundle: BoardMaterialBundle;

  switch (themeId) {
    case "marble": {
      const lt = getPbrTextures("marble", "#f1ece5", "#b9b1a7", 3);
      const dk = getPbrTextures("marble", "#3a3532", "#78695b", 9);
      const fr = getPbrTextures("marble", "#241f1c", "#4b4139", 15);
      bundle = {
        lightSquare: new THREE.MeshPhysicalMaterial({ map: lt.map, bumpMap: lt.bumpMap, bumpScale: 0.012, roughnessMap: lt.roughnessMap, roughness: 0.35, clearcoat: clearcoat ? 0.9 : 0, clearcoatRoughness: 0.14 }),
        darkSquare: new THREE.MeshPhysicalMaterial({ map: dk.map, bumpMap: dk.bumpMap, bumpScale: 0.015, roughnessMap: dk.roughnessMap, roughness: 0.32, clearcoat: clearcoat ? 0.92 : 0, clearcoatRoughness: 0.12 }),
        frame: new THREE.MeshPhysicalMaterial({ map: fr.map, roughness: 0.25, clearcoat: cc, clearcoatRoughness: 0.2 }),
        trim: new THREE.MeshStandardMaterial({ color: "#c99b49", metalness: 0.85, roughness: 0.26 }),
        coordColor: "#e6c786",
      };
      break;
    }
    case "classic-green": {
      const lt = getPbrTextures("wood", "#ece4cc", "#d8c7a3", 2);
      const dk = getPbrTextures("felt", "#4f724d", "#3a5738", 6);
      const fr = getPbrTextures("wood", "#3e2c1e", "#281b11", 11);
      bundle = {
        lightSquare: new THREE.MeshPhysicalMaterial({ map: lt.map, bumpMap: lt.bumpMap, bumpScale: 0.018, roughnessMap: lt.roughnessMap, roughness: 0.55, clearcoat: cc * 0.4 }),
        darkSquare: new THREE.MeshPhysicalMaterial({ map: dk.map, bumpMap: dk.bumpMap, bumpScale: 0.025, roughnessMap: dk.roughnessMap, roughness: 0.88 }),
        frame: new THREE.MeshPhysicalMaterial({ map: fr.map, bumpMap: fr.bumpMap, bumpScale: 0.02, roughness: 0.48, clearcoat: cc * 0.6 }),
        trim: new THREE.MeshStandardMaterial({ color: "#b99252", metalness: 0.72, roughness: 0.34 }),
        coordColor: "#e4cfa4",
      };
      break;
    }
    case "ocean-blue": {
      const lt = getPbrTextures("slate", "#e3ecf4", "#c6d7e6", 4);
      const dk = getPbrTextures("slate", "#3d6282", "#2b4963", 8);
      const fr = getPbrTextures("metal", "#25384b", "#182635", 13);
      bundle = {
        lightSquare: new THREE.MeshPhysicalMaterial({ map: lt.map, bumpMap: lt.bumpMap, bumpScale: 0.012, roughness: 0.28, clearcoat: clearcoat ? 0.75 : 0, clearcoatRoughness: 0.16 }),
        darkSquare: new THREE.MeshPhysicalMaterial({ map: dk.map, bumpMap: dk.bumpMap, bumpScale: 0.016, roughness: 0.26, clearcoat: clearcoat ? 0.82 : 0, clearcoatRoughness: 0.14 }),
        frame: new THREE.MeshPhysicalMaterial({ map: fr.map, metalness: 0.55, roughness: 0.32 }),
        trim: new THREE.MeshStandardMaterial({ color: "#9eb8d1", metalness: 0.88, roughness: 0.22 }),
        coordColor: "#dbe9f5",
      };
      break;
    }
    case "midnight": {
      const lt = getPbrTextures("metal", "#727b8c", "#596272", 5);
      const dk = getPbrTextures("slate", "#232833", "#151921", 10);
      const fr = getPbrTextures("metal", "#161a21", "#0c0f14", 16);
      bundle = {
        lightSquare: new THREE.MeshPhysicalMaterial({ map: lt.map, bumpMap: lt.bumpMap, bumpScale: 0.01, metalness: 0.35, roughness: 0.32, clearcoat: clearcoat ? 0.7 : 0 }),
        darkSquare: new THREE.MeshPhysicalMaterial({ map: dk.map, bumpMap: dk.bumpMap, bumpScale: 0.014, metalness: 0.25, roughness: 0.28, clearcoat: clearcoat ? 0.85 : 0 }),
        frame: new THREE.MeshPhysicalMaterial({ map: fr.map, metalness: 0.65, roughness: 0.28 }),
        trim: new THREE.MeshStandardMaterial({ color: "#9d7b52", metalness: 0.82, roughness: 0.30 }),
        coordColor: "#cbd5e1",
      };
      break;
    }
    case "royal-purple": {
      const lt = getPbrTextures("marble", "#ebe4f0", "#cfc1d9", 7);
      const dk = getPbrTextures("marble", "#523a68", "#352247", 14);
      const fr = getPbrTextures("wood", "#2b1b38", "#190f22", 18);
      bundle = {
        lightSquare: new THREE.MeshPhysicalMaterial({ map: lt.map, bumpMap: lt.bumpMap, bumpScale: 0.012, roughness: 0.28, clearcoat: clearcoat ? 0.82 : 0 }),
        darkSquare: new THREE.MeshPhysicalMaterial({ map: dk.map, bumpMap: dk.bumpMap, bumpScale: 0.015, roughness: 0.26, clearcoat: clearcoat ? 0.88 : 0 }),
        frame: new THREE.MeshPhysicalMaterial({ map: fr.map, roughness: 0.36, clearcoat: cc * 0.7 }),
        trim: new THREE.MeshStandardMaterial({ color: "#d4a843", metalness: 0.86, roughness: 0.24 }),
        coordColor: "#efd896",
      };
      break;
    }
    case "high-contrast": {
      const lt = getPbrTextures("matte", "#ffffff", "#f1f5f9", 1);
      const dk = getPbrTextures("matte", "#1e293b", "#0f172a", 2);
      const fr = getPbrTextures("matte", "#0a0a0a", "#18181b", 3);
      bundle = {
        lightSquare: new THREE.MeshPhysicalMaterial({ map: lt.map, roughness: 0.72 }),
        darkSquare: new THREE.MeshPhysicalMaterial({ map: dk.map, roughness: 0.75 }),
        frame: new THREE.MeshPhysicalMaterial({ map: fr.map, roughness: 0.65 }),
        trim: new THREE.MeshStandardMaterial({ color: "#facc15", metalness: 0.15, roughness: 0.45 }),
        coordColor: "#fde047",
      };
      break;
    }
    case "royal-wood":
    default: {
      const lt = getPbrTextures("wood", "#ead3ad", "#cfb082", 1);
      const dk = getPbrTextures("wood", "#8d5b34", "#663e21", 5);
      const fr = getPbrTextures("wood", "#432818", "#27160c", 12);
      bundle = {
        lightSquare: new THREE.MeshPhysicalMaterial({ map: lt.map, bumpMap: lt.bumpMap, bumpScale: 0.018, roughnessMap: lt.roughnessMap, roughness: 0.42, clearcoat: cc * 0.65, clearcoatRoughness: 0.22 }),
        darkSquare: new THREE.MeshPhysicalMaterial({ map: dk.map, bumpMap: dk.bumpMap, bumpScale: 0.022, roughnessMap: dk.roughnessMap, roughness: 0.40, clearcoat: cc * 0.72, clearcoatRoughness: 0.2 }),
        frame: new THREE.MeshPhysicalMaterial({ map: fr.map, bumpMap: fr.bumpMap, bumpScale: 0.024, roughness: 0.36, clearcoat: cc * 0.8, clearcoatRoughness: 0.18 }),
        trim: new THREE.MeshStandardMaterial({ color: "#c9963e", metalness: 0.86, roughness: 0.26 }),
        coordColor: "#e8cb92",
      };
      break;
    }
  }

  boardMatCache.set(key, bundle);
  return bundle;
}

export function getPieceMaterials(
  styleId: PieceStyleId,
  color: "w" | "b",
  clearcoat: boolean
): PieceMaterialBundle {
  const key = `${styleId}:${color}:${clearcoat ? "cc" : "flat"}`;
  const existing = pieceMatCache.get(key);
  if (existing) return existing;

  const isW = color === "w";
  const felt = new THREE.MeshStandardMaterial({
    color: isW ? "#1f5136" : "#1c1f26",
    roughness: 0.95,
    metalness: 0,
  });

  let bundle: PieceMaterialBundle;

  switch (styleId) {
    case "wooden": {
      const tex = isW
        ? getPbrTextures("wood", "#f7ebd1", "#d9b47a", 21)
        : getPbrTextures("wood", "#623a1c", "#2d1708", 29);
      bundle = {
        body: new THREE.MeshPhysicalMaterial({
          map: tex.map, bumpMap: tex.bumpMap, bumpScale: 0.014,
          roughness: 0.38, clearcoat: clearcoat ? 0.65 : 0, clearcoatRoughness: 0.22,
        }),
        accent: new THREE.MeshStandardMaterial({
          color: isW ? "#e2c28e" : "#40210e",
          roughness: 0.42, metalness: 0.08,
        }),
        felt,
      };
      break;
    }
    case "royal": {
      bundle = {
        body: new THREE.MeshPhysicalMaterial({
          color: isW ? "#f8f3e6" : "#251b32",
          roughness: 0.22, metalness: isW ? 0.05 : 0.18,
          clearcoat: clearcoat ? 0.9 : 0, clearcoatRoughness: 0.12,
        }),
        accent: new THREE.MeshStandardMaterial({
          color: "#d4a443", metalness: 0.92, roughness: 0.22,
        }),
        felt,
      };
      break;
    }
    case "medieval": {
      const tex = isW
        ? getPbrTextures("slate", "#e3e6ea", "#b4bcc6", 33)
        : getPbrTextures("metal", "#38404a", "#191e24", 39);
      bundle = {
        body: new THREE.MeshPhysicalMaterial({
          map: tex.map, bumpMap: tex.bumpMap, bumpScale: 0.02,
          roughness: isW ? 0.42 : 0.36, metalness: isW ? 0.22 : 0.72,
        }),
        accent: new THREE.MeshStandardMaterial({
          color: isW ? "#7e8a97" : "#a18a62", metalness: 0.78, roughness: 0.32,
        }),
        felt,
      };
      break;
    }
    case "modern": {
      // Frosted glass-inspired clearcoat & brushed titanium duotone
      bundle = {
        body: new THREE.MeshPhysicalMaterial({
          color: isW ? "#eef4fa" : "#2a3444",
          roughness: isW ? 0.14 : 0.22,
          metalness: isW ? 0.15 : 0.80,
          clearcoat: clearcoat ? 1.0 : 0,
          clearcoatRoughness: 0.06,
          opacity: isW ? 0.94 : 1.0,
          transparent: isW,
        }),
        accent: new THREE.MeshStandardMaterial({
          color: isW ? "#299e83" : "#4ec4a8",
          metalness: 0.65, roughness: 0.22,
          emissive: isW ? "#0a3b2f" : "#0e4738",
          emissiveIntensity: 0.25,
        }),
        felt,
      };
      break;
    }
    case "minimalist": {
      bundle = {
        body: new THREE.MeshPhysicalMaterial({
          color: isW ? "#f8fafc" : "#1f2733",
          roughness: 0.36, metalness: 0.08,
          clearcoat: clearcoat ? 0.35 : 0,
        }),
        accent: new THREE.MeshStandardMaterial({
          color: isW ? "#cbd5e1" : "#64748b",
          roughness: 0.35, metalness: 0.3,
        }),
        felt,
      };
      break;
    }
    case "accessible": {
      bundle = {
        body: new THREE.MeshPhysicalMaterial({
          color: isW ? "#ffffff" : "#111318",
          roughness: 0.58, metalness: 0,
        }),
        accent: new THREE.MeshStandardMaterial({
          color: isW ? "#facc15" : "#38bdf8",
          roughness: 0.4, metalness: 0.1,
        }),
        felt,
      };
      break;
    }
    case "classic-staunton":
    default: {
      bundle = {
        body: new THREE.MeshPhysicalMaterial({
          color: isW ? "#f5ecd8" : "#2b231d",
          roughness: isW ? 0.28 : 0.26,
          metalness: isW ? 0.02 : 0.08,
          clearcoat: clearcoat ? 0.72 : 0,
          clearcoatRoughness: 0.18,
        }),
        accent: new THREE.MeshStandardMaterial({
          color: isW ? "#efe2c6" : "#3d3128",
          roughness: 0.34, metalness: 0.06,
        }),
        felt,
      };
      break;
    }
  }

  pieceMatCache.set(key, bundle);
  return bundle;
}

export function disposeAll3DMaterials(): void {
  for (const b of boardMatCache.values()) {
    b.lightSquare.dispose();
    b.darkSquare.dispose();
    b.frame.dispose();
    b.trim.dispose();
  }
  boardMatCache.clear();
  for (const p of pieceMatCache.values()) {
    p.body.dispose();
    p.accent.dispose();
    p.felt.dispose();
  }
  pieceMatCache.clear();
}
