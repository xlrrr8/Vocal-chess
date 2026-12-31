// Zero-dependency PWA PNG icon generator using Node built-in zlib + CRC32.
// Generates crisp rounded indigo-gradient chess-emblem icons for manifest & iOS home screen.
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const PUBLIC_DIR = path.resolve(__dirname, "..", "public");

// Precomputed CRC32 lookup table
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function writePng(filePath, size, drawPixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = drawPixel(x / (size - 1), y / (size - 1));
      const idx = rowStart + 1 + x * 4;
      raw[idx] = Math.max(0, Math.min(255, Math.round(r)));
      raw[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      raw[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      raw[idx + 3] = Math.max(0, Math.min(255, Math.round(a)));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw, { level: 9 });
  const png = Buffer.concat([signature, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
  fs.writeFileSync(filePath, png);
  return png.length;
}

function roundedBoxDist(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function inRookEmblem(u, v) {
  // Normalized emblem inside [0.22..0.78] x [0.20..0.82]
  // Base plinth
  if (v >= 0.72 && v <= 0.80 && u >= 0.28 && u <= 0.72) return true;
  if (v >= 0.66 && v <= 0.73 && u >= 0.32 && u <= 0.68) return true;
  // Slightly tapered tower shaft
  if (v >= 0.36 && v <= 0.67) {
    const t = (v - 0.36) / 0.31;
    const hw = 0.13 + t * 0.04;
    if (Math.abs(u - 0.5) <= hw) return true;
  }
  // Collar
  if (v >= 0.31 && v <= 0.37 && u >= 0.32 && u <= 0.68) return true;
  // Battlements (3 crenellations)
  if (v >= 0.21 && v <= 0.32) {
    if (u >= 0.29 && u <= 0.375) return true;
    if (u >= 0.455 && u <= 0.545) return true;
    if (u >= 0.625 && u <= 0.71) return true;
  }
  return false;
}

function inSoundArc(u, v) {
  // Subtle voice-wave arcs on either side of the rook collar/shaft
  const d = Math.hypot(u - 0.5, v - 0.47);
  if (u > 0.72 && v > 0.32 && v < 0.62) {
    if (Math.abs(d - 0.28) < 0.017) return true;
    if (Math.abs(d - 0.35) < 0.015) return true;
  }
  if (u < 0.28 && v > 0.32 && v < 0.62) {
    if (Math.abs(d - 0.28) < 0.017) return true;
    if (Math.abs(d - 0.35) < 0.015) return true;
  }
  return false;
}

function drawIcon(u, v, { maskable }) {
  // Background rounded square (full bleed if maskable/apple-touch-icon)
  const bgDist = maskable ? -1 : roundedBoxDist(u, v, 0.5, 0.5, 0.48, 0.48, 0.20);
  if (bgDist > 0.008) return [0, 0, 0, 0];

  // Rich dark indigo gradient
  const grad = u * 0.55 + v * 0.45;
  let r = 15 + (79 - 15) * grad * 0.72;
  let g = 18 + (70 - 18) * grad * 0.68;
  let b = 46 + (229 - 46) * grad * 0.85;

  // Radial glow behind emblem
  const gd = Math.hypot(u - 0.5, v - 0.46);
  const glow = Math.max(0, 1 - gd / 0.42);
  r += glow * 34;
  g += glow * 28;
  b += glow * 72;

  // Subtle inner ring accent
  const ring = Math.abs(Math.hypot(u - 0.5, v - 0.5) - 0.415);
  if (ring < 0.012 && !maskable) {
    r = r * 0.65 + 165 * 0.35;
    g = g * 0.65 + 180 * 0.35;
    b = b * 0.65 + 252 * 0.35;
  }

  // Scale emblem slightly smaller for maskable safe-zone
  const s = maskable ? 1.25 : 1.05;
  const eu = (u - 0.5) * s + 0.5;
  const ev = (v - 0.5) * s + 0.5;

  // Crisp 2x2 supersampling for emblem anti-aliasing
  let emblemHits = 0;
  let arcHits = 0;
  for (const ox of [-0.0018, 0.0018]) {
    for (const oy of [-0.0018, 0.0018]) {
      if (inRookEmblem(eu + ox, ev + oy)) emblemHits++;
      else if (inSoundArc(eu + ox, ev + oy)) arcHits++;
    }
  }
  if (emblemHits > 0) {
    const t = emblemHits / 4;
    r = r * (1 - t) + 248 * t;
    g = g * (1 - t) + 250 * t;
    b = b * (1 - t) + 252 * t;
  } else if (arcHits > 0) {
    const t = arcHits / 4;
    r = r * (1 - t) + 129 * t;
    g = g * (1 - t) + 140 * t;
    b = b * (1 - t) + 248 * t;
  }

  const alpha = maskable ? 255 : Math.max(0, Math.min(255, (0.008 - bgDist) / 0.012 * 255));
  return [r, g, b, alpha];
}

const outputs = [
  { name: "icon-192.png", size: 192, maskable: false },
  { name: "icon-512.png", size: 512, maskable: false },
  { name: "apple-touch-icon.png", size: 180, maskable: true },
];

for (const out of outputs) {
  const target = path.join(PUBLIC_DIR, out.name);
  const bytes = writePng(target, out.size, (u, v) => drawIcon(u, v, { maskable: out.maskable }));
  console.log(`Generated ${out.name} (${out.size}x${out.size}): ${bytes} bytes`);
}
