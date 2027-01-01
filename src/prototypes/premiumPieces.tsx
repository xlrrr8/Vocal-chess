// Studio-crafted original Staunton SVG chess pieces for Vocal Chess 3.2 prototypes.
// Multi-bezier silhouettes, linear lighting gradients, chamfered bases, contact shadows.
// License: 100% original vector artwork created for Vocal Chess 3.2.

import React from "react";

export type PieceType = "p" | "n" | "b" | "r" | "q" | "k";
export type PieceColor = "w" | "b";
export type PieceFinish = "ivory-ebony" | "slate-silver" | "mineral-cream";

interface FinishPalette {
  top: string;
  bottom: string;
  stroke: string;
  highlight: string;
  detail: string;
  shadow: string;
}

function getFinish(finish: PieceFinish, color: PieceColor): FinishPalette {
  const isW = color === "w";
  if (finish === "slate-silver") {
    return isW
      ? { top: "#ffffff", bottom: "#d5dbe5", stroke: "#232a36", highlight: "#ffffff", detail: "#3b4658", shadow: "rgba(15,23,42,0.28)" }
      : { top: "#3b4454", bottom: "#171c26", stroke: "#0d1118", highlight: "#73829c", detail: "#9fb0cc", shadow: "rgba(0,0,0,0.4)" };
  }
  if (finish === "mineral-cream") {
    return isW
      ? { top: "#fffdf8", bottom: "#e8e3d6", stroke: "#2d3b38", highlight: "#ffffff", detail: "#475955", shadow: "rgba(25,40,36,0.24)" }
      : { top: "#3a4d49", bottom: "#1c2826", stroke: "#0f1716", highlight: "#6d8882", detail: "#a6bdb8", shadow: "rgba(0,0,0,0.38)" };
  }
  // ivory-ebony (Atelier signature)
  return isW
    ? { top: "#fffaf0", bottom: "#dfd1b4", stroke: "#2a2018", highlight: "#ffffff", detail: "#5e462f", shadow: "rgba(42,32,24,0.28)" }
    : { top: "#3c322b", bottom: "#19130f", stroke: "#0d0906", highlight: "#7c6858", detail: "#c8a472", shadow: "rgba(0,0,0,0.44)" };
}

export const PremiumPieceSvg: React.FC<{
  type: PieceType;
  color: PieceColor;
  finish?: PieceFinish;
  className?: string;
}> = ({ type, color, finish = "ivory-ebony", className = "" }) => {
  const pal = getFinish(finish, color);
  const gradId = `vc32-g-${finish}-${color}`;
  const isW = color === "w";
  const sw = isW ? 1.45 : 1.3;

  return (
    <svg viewBox="0 0 48 48" className={`vc32-piece-svg ${className}`} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradId} x1="0.18" y1="0.05" x2="0.86" y2="0.95">
          <stop offset="0%" stopColor={pal.top} />
          <stop offset="100%" stopColor={pal.bottom} />
        </linearGradient>
      </defs>

      {/* Soft grounded contact shadow */}
      <ellipse cx="24" cy="42.2" rx="13.5" ry="2.2" fill={pal.shadow} />

      {type === "p" && (
        <g stroke={pal.stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M24 10.2c2.9 0 5.1 2.2 5.1 5 0 2-1.2 3.8-2.9 4.6 1.5.7 2.6 2 2.9 3.6h-10.2c.3-1.6 1.4-2.9 2.9-3.6-1.7-.8-2.9-2.6-2.9-4.6 0-2.8 2.2-5 5.1-5z"
            fill={`url(#${gradId})`}
          />
          <path
            d="M17.2 23.4h13.6c-.4 1.6-1.5 2.5-2.6 3.2 2 3.2 4.6 6.2 6.8 11.2.4.9.5 1.8.5 2.7H12.5c0-.9.1-1.8.5-2.7 2.2-5 4.8-8 6.8-11.2-1.1-.7-2.2-1.6-2.6-3.2z"
            fill={`url(#${gradId})`}
          />
          <path d="M13 38.2h22" stroke={pal.detail} strokeWidth="1.25" opacity="0.7" />
          <path d="M21.4 12.6a3 3 0 0 0-1.2 2.7" fill="none" stroke={pal.highlight} strokeWidth="1.3" opacity="0.65" />
          <path d="M19.8 28.4c-1.4 2.4-2.6 4.4-4 7.4" fill="none" stroke={pal.highlight} strokeWidth="1.2" opacity="0.45" />
        </g>
      )}

      {type === "r" && (
        <g stroke={pal.stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M11.5 9.2h4.4v4.1h4.6V9.2h7v4.1h4.6V9.2h4.4v7.6l-3.6 3.3V33l2.6 3.2v1.6h1.7v2.9H10.8v-2.9h1.7v-1.6L15.1 33V20.1l-3.6-3.3V9.2z"
            fill={`url(#${gradId})`}
          />
          <path d="M11.8 16.8h24.4M15.1 20.1h17.8M15.1 33h17.8M12.5 36.2h23M10.8 38.2h26.4" fill="none" stroke={pal.detail} strokeWidth="1.1" opacity="0.7" />
          <path d="M17.2 21.8v9.4" fill="none" stroke={pal.highlight} strokeWidth="1.4" opacity="0.5" />
        </g>
      )}

      {type === "n" && (
        <g stroke={pal.stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          {/* Sculpted classic Staunton knight profile */}
          <path
            d="M11.6 40.6h24.8v-2.5c0-1.6-.9-2.7-2.2-3.3 1.4-3.7 2.4-8.4 2.3-13.2-.2-6.7-3.4-11.2-9.6-12.5-1.1-1.9-2.7-3-4.1-3.1-.3 1.4-.4 2.4-.2 3.3-1.1.2-2.2.7-3.1 1.4-2.1 1.5-3.9 4.2-5.7 7.1-1.6 2.5-3.1 4.6-4.2 6.7-.8 1.5-.2 3.2 1.4 3.8 1.5.5 3 .1 4.4-.9 1.6-1.1 3.1-2.5 4.9-2.9.6 1.5-.1 3.6-2 5.4-2.3 2.2-4.6 4.4-5.7 7.4-.5 1.1-.8 2.2-.8 3.3z"
            fill={`url(#${gradId})`}
          />
          {/* Subtle mane flow lines */}
          <path d="M27.3 9.7c4.8 1.8 7.5 6.4 7.7 12.6.1 4.1-.6 8.3-1.9 11.8" fill="none" stroke={pal.highlight} strokeWidth="1.4" opacity="0.48" />
          <path d="M26 11.8c3.2 1.6 5.2 4.7 5.7 9.1M29 18.8c1.1 2.2 1.6 4.9 1.5 8" fill="none" stroke={pal.detail} strokeWidth="1.05" opacity="0.65" />
          {/* Jaw & neck contour */}
          <path d="M11.6 38.1h24.8M18.6 19.6c1-.3 1.9-.6 2.7-1.1" fill="none" stroke={pal.detail} strokeWidth="1.15" opacity="0.7" />
          {/* Sculpted eye & nostril */}
          <circle cx="20.4" cy="15.2" r="1.15" fill={pal.stroke} stroke="none" />
          <path d="M12.5 26.8c.7-.3 1.4-.2 1.9.3" fill="none" stroke={pal.stroke} strokeWidth="1.2" />
        </g>
      )}

      {type === "b" && (
        <g stroke={pal.stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <circle cx="24" cy="8.2" r="2.2" fill={`url(#${gradId})`} />
          <path
            d="M24 10.6c-4.9 3.6-8.4 8.7-8.4 13.7 0 3.7 1.8 6.5 4.2 8.2-.4.9-1.1 1.6-2 2.2h12.4c-.9-.6-1.6-1.3-2-2.2 2.4-1.7 4.2-4.5 4.2-8.2 0-5-3.5-10.1-8.4-13.7z"
            fill={`url(#${gradId})`}
          />
          {/* Mitre slash */}
          <path d="M27.3 14.3l-5.7 5.8" fill="none" stroke={pal.stroke} strokeWidth="1.5" />
          {/* Collar & weighted base */}
          <path
            d="M17 34.7h14v1.8c1.2.4 2.3 1 3.4 1.8v2.4H13.6v-2.4c1.1-.8 2.2-1.4 3.4-1.8v-1.8z"
            fill={`url(#${gradId})`}
          />
          <path d="M24 21.8v7M20.5 25.3h7" fill="none" stroke={pal.detail} strokeWidth="1.45" />
          <path d="M19.8 17c-1.4 2.3-2 4.6-2 7.2" fill="none" stroke={pal.highlight} strokeWidth="1.25" opacity="0.52" />
          <path d="M13.6 38.4h20.8M18.4 32.5h11.2" fill="none" stroke={pal.detail} strokeWidth="1.1" opacity="0.65" />
        </g>
      )}

      {type === "q" && (
        <g stroke={pal.stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M7.6 15.8l4.7 15.6c.4 1.3.9 2.2 1.6 3h20.2c.7-.8 1.2-1.7 1.6-3l4.7-15.6-8.4 8.6-2.4-12.1L24 21.6l-5.6-9.3-2.4 12.1-8.4-8.6z"
            fill={`url(#${gradId})`}
          />
          {/* Five coronet pearls */}
          <circle cx="7.4" cy="13.8" r="2.1" fill={`url(#${gradId})`} />
          <circle cx="17.8" cy="10.2" r="2.1" fill={`url(#${gradId})`} />
          <circle cx="24" cy="8.4" r="2.3" fill={`url(#${gradId})`} />
          <circle cx="30.2" cy="10.2" r="2.1" fill={`url(#${gradId})`} />
          <circle cx="40.6" cy="13.8" r="2.1" fill={`url(#${gradId})`} />
          {/* Double collar & base */}
          <path
            d="M13.5 34.4h21v2.2c1.1.5 2 1.1 2.5 1.8v2.3H11v-2.3c.5-.7 1.4-1.3 2.5-1.8v-2.2z"
            fill={`url(#${gradId})`}
          />
          <path d="M13.4 31.4c6.8-1.9 14.4-1.9 21.2 0M13.5 34.4c6.8-1.5 14.2-1.5 21 0M11 38.4h26" fill="none" stroke={pal.detail} strokeWidth="1.2" opacity="0.72" />
          <path d="M12.5 20.6l2.5 8.8" fill="none" stroke={pal.highlight} strokeWidth="1.2" opacity="0.48" />
        </g>
      )}

      {type === "k" && (
        <g stroke={pal.stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          {/* Classic finial cross */}
          <path d="M24 5.4v7.6M20.2 8.7h7.6" fill="none" stroke={pal.stroke} strokeWidth="2.4" />
          <path d="M24 5.9v6.6M20.7 8.7h6.6" fill="none" stroke={pal.detail} strokeWidth="1.1" />
          {/* Arched imperial crown lobes */}
          <path
            d="M24 19.6c-1.8-3.9-5.8-6.4-9.8-5.1-4.8 1.5-6.6 7.3-3.7 12.6 1.5 2.7 3.2 4.8 3.9 6.6h19.2c.7-1.8 2.4-3.9 3.9-6.6 2.9-5.3 1.1-11.1-3.7-12.6-4-1.3-8 1.2-9.8 5.1z"
            fill={`url(#${gradId})`}
          />
          {/* Weighted tiered base */}
          <path
            d="M13.5 33.7h21v2.6c1.2.5 2.1 1.2 2.5 2v2.4H11v-2.4c.4-.8 1.3-1.5 2.5-2v-2.6z"
            fill={`url(#${gradId})`}
          />
          <path d="M24 19.6v14.1" fill="none" stroke={pal.detail} strokeWidth="1.05" opacity="0.45" />
          <path d="M13.6 31.2c6.7-2 14.1-2 20.8 0M13.5 33.7c6.8-1.6 14.2-1.6 21 0M11 38.4h26" fill="none" stroke={pal.detail} strokeWidth="1.25" opacity="0.72" />
          <path d="M12.2 19.4c-1.2 2.5-.6 5.6 1.4 8.7" fill="none" stroke={pal.highlight} strokeWidth="1.25" opacity="0.52" />
        </g>
      )}
    </svg>
  );
};
