// Procedural high-resolution PBR CanvasTextures (zero external downloads, instant offline PWA,
// 100% original textures with deterministic noise — no third-party asset restrictions).
// Cached globally so every theme shares GPU textures without duplicate allocations.

import * as THREE from "three";

export type ProceduralKind = "wood" | "marble" | "slate" | "felt" | "metal" | "matte";

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const cache = new Map<string, PbrTextureSet>();
const labelCache = new Map<string, THREE.CanvasTexture>();

// Deterministic fast PRNG for reproducible natural grain/veins.
function hash2d(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2d(ix, iy, seed);
  const b = hash2d(ix + 1, iy, seed);
  const c = hash2d(ix, iy + 1, seed);
  const d = hash2d(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += smoothNoise(x * freq, y * freq, seed + i * 19) * amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return val;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function configureTexture(canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function getPbrTextures(
  kind: ProceduralKind,
  baseHex: string,
  accentHex: string,
  seed = 1
): PbrTextureSet {
  const key = `${kind}:${baseHex}:${accentHex}:${seed}`;
  const existing = cache.get(key);
  if (existing) return existing;

  const size = 256;
  const colorCanvas = document.createElement("canvas");
  const bumpCanvas = document.createElement("canvas");
  const roughCanvas = document.createElement("canvas");
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext("2d")!;
  const bCtx = bumpCanvas.getContext("2d")!;
  const rCtx = roughCanvas.getContext("2d")!;

  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const [br, bg, bb] = hexToRgb(baseHex);
  const [ar, ag, ab] = hexToRgb(accentHex);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      let t = 0.5;
      let h = 0.5;
      let rough = 0.5;

      if (kind === "wood") {
        // Longitudinal grain, with gentle irregularity and low contrast rather than wavy stripes.
        const warp = fbm(u * 3, v * 0.9, seed, 3) * 0.65;
        const ring = Math.sin((u * 10.5 + warp) * Math.PI * 2) * 0.5 + 0.5;
        const fine = fbm(u * 48, v * 2.8, seed + 7, 4);
        const broad = fbm(u * 5, v * 1.3, seed + 17, 3);
        t = 0.28 + ring * 0.14 + fine * 0.25 + broad * 0.33;
        h = 0.45 + t * 0.12;
        rough = 0.36 + t * 0.16;
      } else if (kind === "marble") {
        const n = fbm(u * 4.5, v * 4.5, seed, 5);
        const vein = Math.pow(Math.abs(Math.sin((u * 3.2 + v * 2.1 + n * 3.5) * Math.PI)), 6.0);
        t = 1 - vein;
        h = 0.55 - (1 - t) * 0.12;
        rough = 0.14 + (1 - t) * 0.22;
      } else if (kind === "slate") {
        const n = fbm(u * 9, v * 9, seed, 4);
        const speck = hash2d(x, y, seed + 3);
        t = n * 0.8 + speck * 0.2;
        h = t;
        rough = 0.48 + t * 0.28;
      } else if (kind === "felt") {
        const n = fbm(u * 26, v * 26, seed, 3);
        const weave = ((x % 2) ^ (y % 2)) ? 0.08 : -0.04;
        t = Math.max(0, Math.min(1, 0.35 + n * 0.45 + weave));
        h = t;
        rough = 0.86 + n * 0.1;
      } else if (kind === "metal") {
        const brush = fbm(u * 2.5, v * 64, seed, 3);
        t = 0.38 + brush * 0.36;
        h = brush;
        rough = 0.2 + brush * 0.18;
      } else {
        const micro = smoothNoise(u * 18, v * 18, seed) * 0.14;
        t = micro;
        h = 0.5 + micro * 0.2;
        rough = 0.68 + micro * 0.15;
      }

      const idx = (y * size + x) * 4;
      cImg.data[idx] = clampByte(br + (ar - br) * t);
      cImg.data[idx + 1] = clampByte(bg + (ag - bg) * t);
      cImg.data[idx + 2] = clampByte(bb + (ab - bb) * t);
      cImg.data[idx + 3] = 255;

      const bv = clampByte(h * 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      const rv = clampByte(rough * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const set: PbrTextureSet = {
    map: configureTexture(colorCanvas, true),
    bumpMap: configureTexture(bumpCanvas, false),
    roughnessMap: configureTexture(roughCanvas, false),
  };
  cache.set(key, set);
  return set;
}

/** Creates crisp engraved coordinate glyph textures ("a".."h", "1".."8") for the board frame. */
export function getCoordLabelTexture(text: string, colorHex: string): THREE.CanvasTexture {
  const key = `${text}:${colorHex}`;
  const existing = labelCache.get(key);
  if (existing) return existing;

  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = colorHex;
  ctx.font = "600 38px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 32, 34);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  labelCache.set(key, tex);
  return tex;
}

export function disposeProceduralTextures(): void {
  for (const set of cache.values()) {
    set.map.dispose();
    set.bumpMap.dispose();
    set.roughnessMap.dispose();
  }
  cache.clear();
  for (const tex of labelCache.values()) {
    tex.dispose();
  }
  labelCache.clear();
}
