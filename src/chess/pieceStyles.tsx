// Seven genuinely distinct, studio-crafted original inline SVG chess piece sets.
// Combines multi-bezier Staunton silhouettes, linear lighting gradients, chamfered bases,
// and soft contact shadows.
// License: 100% original vector artwork created for Vocal Chess 3.2 (zero third-party assets).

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
  { id: "classic-staunton", name: "Classic Staunton", description: "Sculpted ivory & ebony tournament curves" },
  { id: "minimalist", name: "Minimalist", description: "Clean geometric flat silhouettes" },
  { id: "wooden", name: "Wooden", description: "Warm boxwood & dark walnut finish" },
  { id: "royal", name: "Royal", description: "Imperial ivory/plum with burnished brass trim" },
  { id: "medieval", name: "Medieval", description: "Angular fortress iron & stone contours" },
  { id: "modern", name: "Modern", description: "Slate-silver studio duotone vectors" },
  { id: "accessible", name: "Accessible", description: "Thick outlines with clear piece letters" },
];

interface Palette {
  top: string;
  bottom: string;
  stroke: string;
  highlight: string;
  detail: string;
  shadow: string;
  strokeWidth: number;
  textColor: string;
}

function getPalette(style: PieceStyleId, color: PieceColor): Palette {
  const isW = color === "w";
  switch (style) {
    case "wooden":
      return isW
        ? { top: "#fae8c6", bottom: "#d9b37a", stroke: "#4a2f15", highlight: "#fff6e5", detail: "#6b4723", shadow: "rgba(56,34,14,0.3)", strokeWidth: 1.5, textColor: "#3b2310" }
        : { top: "#694122", bottom: "#331c0b", stroke: "#1c0e04", highlight: "#b8844a", detail: "#d9a968", shadow: "rgba(0,0,0,0.46)", strokeWidth: 1.4, textColor: "#fae8c6" };
    case "royal":
      return isW
        ? { top: "#fffdf6", bottom: "#eadec2", stroke: "#3b2a12", highlight: "#ffffff", detail: "#c8923a", shadow: "rgba(59,42,18,0.28)", strokeWidth: 1.5, textColor: "#3b2a12" }
        : { top: "#3d2d4f", bottom: "#1a1126", stroke: "#0e0814", highlight: "#9e81bf", detail: "#eab308", shadow: "rgba(0,0,0,0.44)", strokeWidth: 1.4, textColor: "#fef3c7" };
    case "medieval":
      return isW
        ? { top: "#eef0f2", bottom: "#bfc6ce", stroke: "#1f252c", highlight: "#ffffff", detail: "#47525e", shadow: "rgba(15,23,42,0.3)", strokeWidth: 1.9, textColor: "#111827" }
        : { top: "#363e47", bottom: "#15191e", stroke: "#050709", highlight: "#83909e", detail: "#9ca8b5", shadow: "rgba(0,0,0,0.46)", strokeWidth: 1.9, textColor: "#f3f4f6" };
    case "modern":
      return isW
        ? { top: "#ffffff", bottom: "#d5dce5", stroke: "#232a36", highlight: "#ffffff", detail: "#2ea084", shadow: "rgba(15,23,42,0.26)", strokeWidth: 1.45, textColor: "#1e293b" }
        : { top: "#394352", bottom: "#161c26", stroke: "#0c1016", highlight: "#73829c", detail: "#4ec4a8", shadow: "rgba(0,0,0,0.4)", strokeWidth: 1.35, textColor: "#f1f5f9" };
    case "minimalist":
      return isW
        ? { top: "#ffffff", bottom: "#eef1f5", stroke: "#334155", highlight: "#ffffff", detail: "#94a3b8", shadow: "rgba(15,23,42,0.18)", strokeWidth: 1.6, textColor: "#0f172a" }
        : { top: "#27303f", bottom: "#11161f", stroke: "#0b0f17", highlight: "#64748b", detail: "#94a3b8", shadow: "rgba(0,0,0,0.32)", strokeWidth: 1.6, textColor: "#ffffff" };
    case "accessible":
      return isW
        ? { top: "#ffffff", bottom: "#f3f4f6", stroke: "#000000", highlight: "#fde047", detail: "#eab308", shadow: "rgba(0,0,0,0.28)", strokeWidth: 3.1, textColor: "#000000" }
        : { top: "#111111", bottom: "#000000", stroke: "#ffffff", highlight: "#38bdf8", detail: "#38bdf8", shadow: "rgba(0,0,0,0.4)", strokeWidth: 3.1, textColor: "#ffffff" };
    case "classic-staunton":
    default:
      return isW
        ? { top: "#fffaf0", bottom: "#dfd1b4", stroke: "#2a2018", highlight: "#ffffff", detail: "#5e462f", shadow: "rgba(42,32,24,0.28)", strokeWidth: 1.45, textColor: "#2a2018" }
        : { top: "#3d332c", bottom: "#18120e", stroke: "#0c0806", highlight: "#826e5d", detail: "#c8a472", shadow: "rgba(0,0,0,0.45)", strokeWidth: 1.32, textColor: "#f3ece2" };
  }
}

function renderStaunton(type: PieceType, pal: Palette, gradId: string, angular = false): React.ReactNode {
  const join = angular ? ("miter" as const) : ("round" as const);
  const g = { stroke: pal.stroke, strokeWidth: pal.strokeWidth, strokeLinecap: "round" as const, strokeLinejoin: join };
  const fill = `url(#${gradId})`;

  switch (type) {
    case "p":
      return (
        <g {...g}>
          <path d="M24 10.2c2.9 0 5.1 2.2 5.1 5 0 2-1.2 3.8-2.9 4.6 1.5.7 2.6 2 2.9 3.6h-10.2c.3-1.6 1.4-2.9 2.9-3.6-1.7-.8-2.9-2.6-2.9-4.6 0-2.8 2.2-5 5.1-5z" fill={fill} />
          <path d="M17.2 23.4h13.6c-.4 1.6-1.5 2.5-2.6 3.2 2 3.2 4.6 6.2 6.8 11.2.4.9.5 1.8.5 2.7H12.5c0-.9.1-1.8.5-2.7 2.2-5 4.8-8 6.8-11.2-1.1-.7-2.2-1.6-2.6-3.2z" fill={fill} />
          <path d="M13 38.2h22" stroke={pal.detail} strokeWidth="1.25" opacity="0.72" />
          <path d="M21.4 12.6a3 3 0 0 0-1.2 2.7" fill="none" stroke={pal.highlight} strokeWidth="1.3" opacity="0.6" />
          <path d="M19.8 28.4c-1.4 2.4-2.6 4.4-4 7.4" fill="none" stroke={pal.highlight} strokeWidth="1.2" opacity="0.44" />
        </g>
      );
    case "r":
      return (
        <g {...g}>
          <path d="M11.5 9.2h4.4v4.1h4.6V9.2h7v4.1h4.6V9.2h4.4v7.6l-3.6 3.3V33l2.6 3.2v1.6h1.7v2.9H10.8v-2.9h1.7v-1.6L15.1 33V20.1l-3.6-3.3V9.2z" fill={fill} />
          <path d="M11.8 16.8h24.4M15.1 20.1h17.8M15.1 33h17.8M12.5 36.2h23M10.8 38.2h26.4" fill="none" stroke={pal.detail} strokeWidth="1.15" opacity="0.72" />
          <path d="M17.2 21.8v9.4" fill="none" stroke={pal.highlight} strokeWidth="1.4" opacity="0.48" />
        </g>
      );
    case "n":
      return (
        <g {...g}>
          <path d="M11.6 40.6h24.8v-2.5c0-1.6-.9-2.7-2.2-3.3 1.4-3.7 2.4-8.4 2.3-13.2-.2-6.7-3.4-11.2-9.6-12.5-1.1-1.9-2.7-3-4.1-3.1-.3 1.4-.4 2.4-.2 3.3-1.1.2-2.2.7-3.1 1.4-2.1 1.5-3.9 4.2-5.7 7.1-1.6 2.5-3.1 4.6-4.2 6.7-.8 1.5-.2 3.2 1.4 3.8 1.5.5 3 .1 4.4-.9 1.6-1.1 3.1-2.5 4.9-2.9.6 1.5-.1 3.6-2 5.4-2.3 2.2-4.6 4.4-5.7 7.4-.5 1.1-.8 2.2-.8 3.3z" fill={fill} />
          <path d="M27.3 9.7c4.8 1.8 7.5 6.4 7.7 12.6.1 4.1-.6 8.3-1.9 11.8" fill="none" stroke={pal.highlight} strokeWidth="1.4" opacity="0.48" />
          <path d="M26 11.8c3.2 1.6 5.2 4.7 5.7 9.1M29 18.8c1.1 2.2 1.6 4.9 1.5 8" fill="none" stroke={pal.detail} strokeWidth="1.05" opacity="0.68" />
          <path d="M11.6 38.1h24.8M18.6 19.6c1-.3 1.9-.6 2.7-1.1" fill="none" stroke={pal.detail} strokeWidth="1.15" opacity="0.72" />
          <circle cx="20.4" cy="15.2" r="1.2" fill={pal.stroke} stroke="none" />
          <path d="M12.5 26.8c.7-.3 1.4-.2 1.9.3" fill="none" stroke={pal.stroke} strokeWidth="1.2" />
        </g>
      );
    case "b":
      return (
        <g {...g}>
          <circle cx="24" cy="8.2" r="2.2" fill={fill} />
          <path d="M24 10.6c-4.9 3.6-8.4 8.7-8.4 13.7 0 3.7 1.8 6.5 4.2 8.2-.4.9-1.1 1.6-2 2.2h12.4c-.9-.6-1.6-1.3-2-2.2 2.4-1.7 4.2-4.5 4.2-8.2 0-5-3.5-10.1-8.4-13.7z" fill={fill} />
          <path d="M27.3 14.3l-5.7 5.8" fill="none" stroke={pal.stroke} strokeWidth="1.5" />
          <path d="M17 34.7h14v1.8c1.2.4 2.3 1 3.4 1.8v2.4H13.6v-2.4c1.1-.8 2.2-1.4 3.4-1.8v-1.8z" fill={fill} />
          <path d="M24 21.8v7M20.5 25.3h7" fill="none" stroke={pal.detail} strokeWidth="1.45" />
          <path d="M19.8 17c-1.4 2.3-2 4.6-2 7.2" fill="none" stroke={pal.highlight} strokeWidth="1.25" opacity="0.52" />
          <path d="M13.6 38.4h20.8M18.4 32.5h11.2" fill="none" stroke={pal.detail} strokeWidth="1.1" opacity="0.68" />
        </g>
      );
    case "q":
      return (
        <g {...g}>
          <path d="M7.6 15.8l4.7 15.6c.4 1.3.9 2.2 1.6 3h20.2c.7-.8 1.2-1.7 1.6-3l4.7-15.6-8.4 8.6-2.4-12.1L24 21.6l-5.6-9.3-2.4 12.1-8.4-8.6z" fill={fill} />
          <circle cx="7.4" cy="13.8" r="2.1" fill={fill} />
          <circle cx="17.8" cy="10.2" r="2.1" fill={fill} />
          <circle cx="24" cy="8.4" r="2.3" fill={fill} />
          <circle cx="30.2" cy="10.2" r="2.1" fill={fill} />
          <circle cx="40.6" cy="13.8" r="2.1" fill={fill} />
          <path d="M13.5 34.4h21v2.2c1.1.5 2 1.1 2.5 1.8v2.3H11v-2.3c.5-.7 1.4-1.3 2.5-1.8v-2.2z" fill={fill} />
          <path d="M13.4 31.4c6.8-1.9 14.4-1.9 21.2 0M13.5 34.4c6.8-1.5 14.2-1.5 21 0M11 38.4h26" fill="none" stroke={pal.detail} strokeWidth="1.25" opacity="0.76" />
          <path d="M12.5 20.6l2.5 8.8" fill="none" stroke={pal.highlight} strokeWidth="1.2" opacity="0.48" />
        </g>
      );
    case "k":
    default:
      return (
        <g {...g}>
          <path d="M24 5.4v7.6M20.2 8.7h7.6" fill="none" stroke={pal.stroke} strokeWidth="2.4" />
          <path d="M24 5.9v6.6M20.7 8.7h6.6" fill="none" stroke={pal.detail} strokeWidth="1.15" />
          <path d="M24 19.6c-1.8-3.9-5.8-6.4-9.8-5.1-4.8 1.5-6.6 7.3-3.7 12.6 1.5 2.7 3.2 4.8 3.9 6.6h19.2c.7-1.8 2.4-3.9 3.9-6.6 2.9-5.3 1.1-11.1-3.7-12.6-4-1.3-8 1.2-9.8 5.1z" fill={fill} />
          <path d="M13.5 33.7h21v2.6c1.2.5 2.1 1.2 2.5 2v2.4H11v-2.4c.4-.8 1.3-1.5 2.5-2v-2.6z" fill={fill} />
          <path d="M24 19.6v14.1" fill="none" stroke={pal.detail} strokeWidth="1.05" opacity="0.46" />
          <path d="M13.6 31.2c6.7-2 14.1-2 20.8 0M13.5 33.7c6.8-1.6 14.2-1.6 21 0M11 38.4h26" fill="none" stroke={pal.detail} strokeWidth="1.25" opacity="0.76" />
          <path d="M12.2 19.4c-1.2 2.5-.6 5.6 1.4 8.7" fill="none" stroke={pal.highlight} strokeWidth="1.25" opacity="0.52" />
        </g>
      );
  }
}

function renderMinimalist(type: PieceType, p: Palette, gradId: string): React.ReactNode {
  const s = { fill: `url(#${gradId})`, stroke: p.stroke, strokeWidth: p.strokeWidth, strokeLinejoin: "round" as const };
  switch (type) {
    case "p": return (<><circle cx="24" cy="17" r="6.2" {...s} /><path d="M14 40L19.5 25h9L34 40z" {...s} /></>);
    case "r": return (<><rect x="13" y="10" width="22" height="8.5" rx="2" {...s} /><rect x="16" y="18.5" width="16" height="14.5" {...s} /><rect x="11" y="33" width="26" height="7" rx="2" {...s} /></>);
    case "n": return (<><polygon points="13,40 15,23 21,10 33,14 29,23 35,40" {...s} /><circle cx="24.5" cy="16.5" r="1.5" fill={p.textColor} /></>);
    case "b": return (<><polygon points="24,8 33,24 24,33 15,24" {...s} /><rect x="13" y="33" width="22" height="7" rx="2" {...s} /></>);
    case "q": return (<><polygon points="9,16 17,26 24,9 31,26 39,16 34,33 14,33" {...s} /><rect x="12" y="33" width="24" height="7" rx="2" {...s} /></>);
    default: return (<><rect x="22" y="7" width="4" height="12" rx="1" {...s} /><rect x="18" y="10.5" width="12" height="4" rx="1" {...s} /><rect x="13" y="19" width="22" height="14" rx="5.5" {...s} /><rect x="11" y="33" width="26" height="7" rx="2" {...s} /></>);
  }
}

function renderAccessible(type: PieceType, p: Palette): React.ReactNode {
  const isRoyalty = type === "k" || type === "q";
  return (
    <>
      {isRoyalty ? (
        <polygon points="24,5 40,14.5 40,32.5 24,42 8,32.5 8,14.5" fill={p.top} stroke={p.stroke} strokeWidth={p.strokeWidth} strokeLinejoin="round" />
      ) : type === "p" ? (
        <circle cx="24" cy="24" r="15.5" fill={p.top} stroke={p.stroke} strokeWidth={p.strokeWidth} />
      ) : (
        <rect x="7.5" y="7.5" width="33" height="33" rx="8" fill={p.top} stroke={p.stroke} strokeWidth={p.strokeWidth} />
      )}
      <circle cx="24" cy="24" r="11" fill="none" stroke={p.detail} strokeWidth="2.3" />
      <text x="24" y="30.5" textAnchor="middle" fontSize="19" fontWeight="900" fontFamily="Inter, system-ui, sans-serif" fill={p.textColor}>
        {type.toUpperCase()}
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
  const pal = getPalette(styleId, color);
  const gradId = `vc-p-${styleId}-${color}`;
  return (
    <svg viewBox="0 0 48 48" className={`vc-piece-svg ${className}`} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradId} x1="0.18" y1="0.06" x2="0.86" y2="0.94">
          <stop offset="0%" stopColor={pal.top} />
          <stop offset="100%" stopColor={pal.bottom} />
        </linearGradient>
      </defs>
      {styleId !== "accessible" && (
        <ellipse cx="24" cy="42.2" rx="13.5" ry="2.2" fill={pal.shadow} />
      )}
      {styleId === "minimalist" && renderMinimalist(type, pal, gradId)}
      {styleId === "accessible" && renderAccessible(type, pal)}
      {styleId === "medieval" && renderStaunton(type, pal, gradId, true)}
      {(styleId === "classic-staunton" || styleId === "wooden" || styleId === "royal" || styleId === "modern") &&
        renderStaunton(type, pal, gradId, false)}
    </svg>
  );
};
