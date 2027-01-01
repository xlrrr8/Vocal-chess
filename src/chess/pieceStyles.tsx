// Seven genuinely distinct, 100% original inline SVG chess piece sets.
// License: Original vector artwork created for Vocal Chess 3.1 (zero third-party assets).

import React from "react";
import type { PieceStyleId } from "../platform/preferences/preferencesStore";

export type PieceType = "p" | "n" | "b" | "r" | "q" | "k";
export type PieceColor = "w" | "b";

export interface PieceStyleDefinition {
  id: PieceStyleId;
  name: string;
  description: string;
}

export const PIECE_STYLES: PieceStyleDefinition[] = [
  { id: "classic-staunton", name: "Classic Staunton", description: "Balanced tournament silhouettes" },
  { id: "minimalist", name: "Minimalist", description: "Clean geometric flat icons" },
  { id: "wooden", name: "Wooden", description: "Warm carved ivory and walnut tones" },
  { id: "royal", name: "Royal", description: "Ornate crowned forms with gold trim" },
  { id: "medieval", name: "Medieval", description: "Bold angular fortress silhouettes" },
  { id: "modern", name: "Modern", description: "Contemporary duotone vector craft" },
  { id: "accessible", name: "Accessible", description: "Thick outlines with clear letter badges" },
];

interface Palette {
  fill: string;
  stroke: string;
  accent: string;
  strokeWidth: number;
  textColor: string;
  rx?: number;
}

function getPalette(style: PieceStyleId, color: PieceColor): Palette {
  const isW = color === "w";
  switch (style) {
    case "wooden":
      return isW
        ? { fill: "#f7e6c4", stroke: "#5c3d1e", accent: "#d4a359", strokeWidth: 2, textColor: "#3b2310" }
        : { fill: "#59371e", stroke: "#26150a", accent: "#b8844a", strokeWidth: 2, textColor: "#f7e6c4" };
    case "royal":
      return isW
        ? { fill: "#fdfbf4", stroke: "#4a3210", accent: "#eab308", strokeWidth: 2, textColor: "#4a3210" }
        : { fill: "#2e1f47", stroke: "#0f0a1a", accent: "#f59e0b", strokeWidth: 2, textColor: "#fef3c7" };
    case "medieval":
      return isW
        ? { fill: "#e5e7eb", stroke: "#1f2937", accent: "#94a3b8", strokeWidth: 2.6, textColor: "#111827" }
        : { fill: "#1f2937", stroke: "#030712", accent: "#6b7280", strokeWidth: 2.6, textColor: "#f9fafb" };
    case "modern":
      return isW
        ? { fill: "#f8fafc", stroke: "#334155", accent: "#6366f1", strokeWidth: 1.8, textColor: "#1e293b" }
        : { fill: "#1e293b", stroke: "#0f172a", accent: "#818cf8", strokeWidth: 1.8, textColor: "#f8fafc" };
    case "minimalist":
      return isW
        ? { fill: "#ffffff", stroke: "#475569", accent: "#cbd5e1", strokeWidth: 1.7, textColor: "#0f172a" }
        : { fill: "#0f172a", stroke: "#0f172a", accent: "#475569", strokeWidth: 1.7, textColor: "#ffffff" };
    case "accessible":
      return isW
        ? { fill: "#ffffff", stroke: "#000000", accent: "#fde047", strokeWidth: 3.1, textColor: "#000000" }
        : { fill: "#000000", stroke: "#ffffff", accent: "#38bdf8", strokeWidth: 3.1, textColor: "#ffffff" };
    case "classic-staunton":
    default:
      return isW
        ? { fill: "#faf8f3", stroke: "#1e2430", accent: "#e2dccd", strokeWidth: 2.1, textColor: "#1e2430" }
        : { fill: "#232936", stroke: "#0b0f17", accent: "#505a70", strokeWidth: 2.1, textColor: "#f1f5f9" };
  }
}

function renderClassicShape(type: PieceType, p: Palette, royalTrim: boolean, angular: boolean): React.ReactNode {
  const s = { fill: p.fill, stroke: p.stroke, strokeWidth: p.strokeWidth, strokeLinejoin: (angular ? "miter" : "round") as "miter" | "round", strokeLinecap: "round" as const };
  const trim = { fill: p.accent, stroke: p.stroke, strokeWidth: 1.2 };
  switch (type) {
    case "p":
      return (
        <>
          <circle cx="22.5" cy="14" r={angular ? "5.2" : "5.8"} {...s} />
          <path d={angular ? "M16 37 L19 21 L26 21 L29 37 Z" : "M14 37 C14 31 17.5 27 18.5 21 H26.5 C27.5 27 31 31 31 37 Z"} {...s} />
          <rect x="11" y="36.5" width="23" height="4.5" rx={angular ? "0.5" : "2.2"} {...(royalTrim ? trim : s)} />
        </>
      );
    case "r":
      return (
        <>
          <path
            d={angular
              ? "M11 9 H16 V13 H20 V9 H25 V13 H29 V9 H34 V18 L30 21 V35 H15 V21 L11 18 Z"
              : "M12 10 H16.5 V14 H20.2 V10 H24.8 V14 H28.5 V10 H33 V18.5 L29.5 21 V34.5 H15.5 V21 L12 18.5 Z"}
            {...s}
          />
          <rect x="13" y="34" width="19" height="3" rx="1" {...(royalTrim ? trim : s)} />
          <rect x="10" y="36.5" width="25" height="4.5" rx={angular ? "0.5" : "2"} {...s} />
          {royalTrim && <line x1="15.5" y1="21" x2="29.5" y2="21" stroke={p.accent} strokeWidth="2.4" />}
        </>
      );
    case "n":
      return (
        <>
          <path
            d={angular
              ? "M13 36 L14 27 L19 22 L12 20 L14 14 L21 9 L28 11 L33 21 L32 36 Z"
              : "M13.5 36.5 C13.5 29 17 25 20.5 22 L13.5 20.5 C12 17 15.5 11.5 22 9.5 C27 9 32 13.5 32.5 22 L31.5 36.5 Z"}
            {...s}
          />
          <circle cx="19" cy="15.5" r="1.4" fill={royalTrim ? p.accent : p.stroke} />
          <rect x="10.5" y="36.5" width="24" height="4.5" rx={angular ? "0.5" : "2"} {...(royalTrim ? trim : s)} />
        </>
      );
    case "b":
      return (
        <>
          <circle cx="22.5" cy="9" r="2.6" {...(royalTrim ? trim : s)} />
          <path
            d={angular
              ? "M15 34 L13 21 L22.5 11 L32 21 L30 34 Z"
              : "M15.5 34 C14.5 27 13.5 22 22.5 11.5 C31.5 22 30.5 27 29.5 34 Z"}
            {...s}
          />
          <line x1="22.5" y1="18" x2="22.5" y2="25" stroke={royalTrim ? p.accent : p.stroke} strokeWidth="2.1" />
          <line x1="19" y1="21.5" x2="26" y2="21.5" stroke={royalTrim ? p.accent : p.stroke} strokeWidth="2.1" />
          <rect x="11" y="36.5" width="23" height="4.5" rx={angular ? "0.5" : "2.2"} {...s} />
          <path d="M13 36.5 Q22.5 32.5 32 36.5" fill="none" stroke={royalTrim ? p.accent : p.stroke} strokeWidth="2" />
        </>
      );
    case "q":
      return (
        <>
          <circle cx="9.5" cy="14" r="2.2" {...(royalTrim ? trim : s)} />
          <circle cx="16" cy="10.5" r="2.2" {...(royalTrim ? trim : s)} />
          <circle cx="22.5" cy="9" r="2.3" {...(royalTrim ? trim : s)} />
          <circle cx="29" cy="10.5" r="2.2" {...(royalTrim ? trim : s)} />
          <circle cx="35.5" cy="14" r="2.2" {...(royalTrim ? trim : s)} />
          <path d="M10.5 16 L15 34.5 H30 L34.5 16 L28.5 23 L22.5 11.5 L16.5 23 Z" {...s} />
          <rect x="11" y="36" width="23" height="5" rx={angular ? "0.5" : "2.2"} {...(royalTrim ? trim : s)} />
          {royalTrim && <line x1="14.5" y1="31.5" x2="30.5" y2="31.5" stroke={p.accent} strokeWidth="2.4" />}
        </>
      );
    case "k":
    default:
      return (
        <>
          <line x1="22.5" y1="5.5" x2="22.5" y2="14" stroke={royalTrim ? p.accent : p.stroke} strokeWidth="2.8" strokeLinecap="round" />
          <line x1="18.2" y1="9.2" x2="26.8" y2="9.2" stroke={royalTrim ? p.accent : p.stroke} strokeWidth="2.8" strokeLinecap="round" />
          <path
            d={angular
              ? "M13.5 34.5 L9.5 19 L17.5 15 L22.5 20 L27.5 15 L35.5 19 L31.5 34.5 Z"
              : "M14 34.5 C9.5 26 8.5 18 15.5 15.5 C19.5 14.5 21.5 17 22.5 19 C23.5 17 25.5 14.5 29.5 15.5 C36.5 18 35.5 26 31 34.5 Z"}
            {...s}
          />
          <rect x="10.5" y="36" width="24" height="5" rx={angular ? "0.5" : "2.2"} {...(royalTrim ? trim : s)} />
          <line x1="13.8" y1="31.5" x2="31.2" y2="31.5" stroke={royalTrim ? p.accent : p.stroke} strokeWidth="2.1" />
        </>
      );
  }
}

function renderMinimalistShape(type: PieceType, p: Palette): React.ReactNode {
  const s = { fill: p.fill, stroke: p.stroke, strokeWidth: p.strokeWidth };
  switch (type) {
    case "p":
      return (
        <>
          <circle cx="22.5" cy="16" r="6" {...s} />
          <path d="M13 38 L18.5 24 H26.5 L32 38 Z" {...s} />
        </>
      );
    case "r":
      return (
        <>
          <rect x="12" y="10" width="21" height="8" rx="1.5" {...s} />
          <rect x="15" y="18" width="15" height="14" {...s} />
          <rect x="10" y="32" width="25" height="7" rx="1.5" {...s} />
        </>
      );
    case "n":
      return (
        <>
          <polygon points="12,38 14,22 20,10 31,14 27,22 33,38" {...s} />
          <circle cx="23" cy="16" r="1.5" fill={p.textColor} />
        </>
      );
    case "b":
      return (
        <>
          <polygon points="22.5,8 31,24 22.5,33 14,24" {...s} />
          <rect x="12" y="33" width="21" height="6" rx="1.5" {...s} />
        </>
      );
    case "q":
      return (
        <>
          <polygon points="9,15 16,25 22.5,9 29,25 36,15 32,33 13,33" {...s} />
          <rect x="11" y="33" width="23" height="6" rx="1.5" {...s} />
        </>
      );
    case "k":
    default:
      return (
        <>
          <rect x="20.5" y="7" width="4" height="12" rx="1" {...s} />
          <rect x="16.5" y="10.5" width="12" height="4" rx="1" {...s} />
          <rect x="12" y="19" width="21" height="14" rx="5" {...s} />
          <rect x="10" y="33" width="25" height="6" rx="1.5" {...s} />
        </>
      );
  }
}

function renderModernShape(type: PieceType, p: Palette): React.ReactNode {
  return (
    <>
      <g transform="translate(1.2 1.8)" opacity="0.22">
        {renderClassicShape(type, { ...p, fill: p.accent, stroke: p.accent }, false, false)}
      </g>
      {renderClassicShape(type, p, false, false)}
      <line x1="15" y1="38.7" x2="30" y2="38.7" stroke={p.accent} strokeWidth="1.9" strokeLinecap="round" />
    </>
  );
}

function renderAccessibleShape(type: PieceType, p: Palette): React.ReactNode {
  const letter = type.toUpperCase();
  const isRoyalty = type === "k" || type === "q";
  return (
    <>
      {isRoyalty ? (
        <polygon
          points="22.5,5 38,14 38,31 22.5,40 7,31 7,14"
          fill={p.fill}
          stroke={p.stroke}
          strokeWidth={p.strokeWidth}
          strokeLinejoin="round"
        />
      ) : type === "p" ? (
        <circle cx="22.5" cy="23.5" r="14.5" fill={p.fill} stroke={p.stroke} strokeWidth={p.strokeWidth} />
      ) : (
        <rect x="7" y="7" width="31" height="31" rx="7" fill={p.fill} stroke={p.stroke} strokeWidth={p.strokeWidth} />
      )}
      <circle cx="22.5" cy="22.5" r="10.2" fill="none" stroke={p.accent} strokeWidth="2.2" opacity="0.95" />
      <text
        x="22.5"
        y="28.5"
        textAnchor="middle"
        fontSize="18"
        fontWeight="900"
        fontFamily="Inter, system-ui, sans-serif"
        fill={p.textColor}
      >
        {letter}
      </text>
    </>
  );
}

export const ChessPieceSvg: React.FC<{
  type: PieceType;
  color: PieceColor;
  styleId: PieceStyleId;
  className?: string;
}> = ({ type, color, styleId, className = "" }) => {
  const palette = getPalette(styleId, color);
  return (
    <svg
      viewBox="0 0 45 45"
      className={`vc-piece-svg ${className}`}
      aria-hidden="true"
      focusable="false"
    >
      {styleId === "minimalist" && renderMinimalistShape(type, palette)}
      {styleId === "modern" && renderModernShape(type, palette)}
      {styleId === "accessible" && renderAccessibleShape(type, palette)}
      {styleId === "royal" && renderClassicShape(type, palette, true, false)}
      {styleId === "medieval" && renderClassicShape(type, palette, false, true)}
      {styleId === "wooden" && renderClassicShape(type, palette, true, false)}
      {styleId === "classic-staunton" && renderClassicShape(type, palette, false, false)}
    </svg>
  );
};
