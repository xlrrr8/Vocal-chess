// Renders an individual 3D chess piece with shared geometry/materials,
// smooth eased parabolic move/hop animation, selection lift, and hover micro-interaction.

import React, { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type * as THREE from "three";
import type { PieceStyleId } from "../platform/preferences/preferencesStore";
import type { PieceColor, PieceType } from "../chess/pieceStyles";
import { getPieceAssembly } from "./pieceGeometries";
import { getPieceMaterials } from "./materials3d";
import { squareToWorld } from "./cameraPresets";

interface ChessPiece3DProps {
  id: string;
  type: PieceType;
  color: PieceColor;
  square: string;
  animateFrom?: string;
  pieceStyle: PieceStyleId;
  clearcoat: boolean;
  castReceiveShadow: boolean;
  selected: boolean;
  hovered: boolean;
  animations: boolean;
  onSelect: (square: string) => void;
  onHover: (square: string | null) => void;
}

const ANIM_DURATION_S = 0.34;

const ChessPiece3D: React.FC<ChessPiece3DProps> = ({
  type,
  color,
  square,
  animateFrom,
  pieceStyle,
  clearcoat,
  castReceiveShadow,
  selected,
  hovered,
  animations,
  onSelect,
  onHover,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const { invalidate } = useThree();

  const assembly = useMemo(() => getPieceAssembly(pieceStyle, type), [pieceStyle, type]);
  const materials = useMemo(
    () => getPieceMaterials(pieceStyle, color, clearcoat),
    [pieceStyle, color, clearcoat]
  );

  const [targetX, targetZ] = squareToWorld(square);
  const animRef = useRef<{
    active: boolean;
    fromX: number;
    fromZ: number;
    toX: number;
    toZ: number;
    elapsed: number;
    arcHeight: number;
  }>({
    active: false,
    fromX: targetX,
    fromZ: targetZ,
    toX: targetX,
    toZ: targetZ,
    elapsed: 0,
    arcHeight: 0,
  });

  useEffect(() => {
    if (animations && animateFrom && animateFrom !== square) {
      const [fx, fz] = squareToWorld(animateFrom);
      animRef.current = {
        active: true,
        fromX: fx,
        fromZ: fz,
        toX: targetX,
        toZ: targetZ,
        elapsed: 0,
        arcHeight: type === "n" ? 1.1 : 0.24,
      };
      if (groupRef.current) {
        groupRef.current.position.set(fx, 0, fz);
      }
      invalidate();
    } else {
      animRef.current.active = false;
      if (groupRef.current) {
        groupRef.current.position.set(targetX, selected ? 0.14 : hovered ? 0.045 : 0, targetZ);
      }
      invalidate();
    }
  }, [square, animateFrom, targetX, targetZ, animations, type, selected, hovered, invalidate]);

  useFrame((_, delta) => {
    const g = groupRef.current;
    if (!g) return;
    const anim = animRef.current;
    if (anim.active) {
      anim.elapsed += Math.min(delta, 0.05);
      const rawT = Math.min(1, anim.elapsed / ANIM_DURATION_S);
      // Cubic ease-out
      const t = 1 - Math.pow(1 - rawT, 3);
      const x = anim.fromX + (anim.toX - anim.fromX) * t;
      const z = anim.fromZ + (anim.toZ - anim.fromZ) * t;
      const y = Math.sin(rawT * Math.PI) * anim.arcHeight;
      g.position.set(x, y, z);
      if (rawT >= 1) {
        anim.active = false;
        g.position.set(anim.toX, selected ? 0.14 : hovered ? 0.045 : 0, anim.toZ);
      } else {
        invalidate();
      }
      return;
    }

    const goalY = selected ? 0.14 : hovered ? 0.045 : 0;
    const dy = goalY - g.position.y;
    if (Math.abs(dy) > 0.002) {
      g.position.y += dy * Math.min(1, delta * 16);
      invalidate();
    } else if (g.position.y !== goalY) {
      g.position.y = goalY;
    }
  });

  // Turn knights side-on so their horse profiles are distinguishable at the standard camera angle.
  const rotY = type === "n" ? (color === "w" ? Math.PI / 2 : -Math.PI / 2) : 0;

  return (
    <group
      ref={groupRef}
      position={[targetX, 0, targetZ]}
      rotation={[0, rotY, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(square);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHover(square);
      }}
      onPointerOut={(e) => {
        e.stopPropagation();
        onHover(null);
      }}
    >
      {assembly.map((part, idx) => {
        const mat =
          part.role === "accent"
            ? materials.accent
            : part.role === "felt"
              ? materials.felt
              : materials.body;
        return (
          <mesh
            key={idx}
            geometry={part.geometry}
            material={mat}
            position={part.position}
            rotation={part.rotation}
            scale={part.scale}
            castShadow={castReceiveShadow && part.role !== "felt"}
            receiveShadow={castReceiveShadow && part.role !== "felt"}
          />
        );
      })}
    </group>
  );
};

/** Short shrinking fade animation for captured pieces so captures feel tactile & crisp. */
export const CapturedPieceGhost3D: React.FC<{
  type: PieceType;
  color: PieceColor;
  square: string;
  pieceStyle: PieceStyleId;
  clearcoat: boolean;
}> = ({ type, color, square, pieceStyle, clearcoat }) => {
  const ref = useRef<THREE.Group>(null);
  const progress = useRef(0);
  const { invalidate } = useThree();

  const assembly = useMemo(() => getPieceAssembly(pieceStyle, type), [pieceStyle, type]);
  const materials = useMemo(
    () => getPieceMaterials(pieceStyle, color, clearcoat),
    [pieceStyle, color, clearcoat]
  );
  const [x, z] = squareToWorld(square);

  useFrame((_, delta) => {
    const g = ref.current;
    if (!g || progress.current >= 1) return;
    progress.current = Math.min(1, progress.current + Math.min(delta, 0.05) / 0.24);
    const s = Math.max(0.001, 1 - progress.current * progress.current);
    g.scale.set(s, s * 1.12, s);
    g.position.y = progress.current * 0.42;
    g.visible = progress.current < 1;
    if (progress.current < 1) invalidate();
  });

  return (
    <group ref={ref} position={[x, 0, z]} rotation={[0, type === "n" ? (color === "w" ? Math.PI / 2 : -Math.PI / 2) : 0, 0]}>
      {assembly.map((part, idx) => (
        <mesh
          key={idx}
          geometry={part.geometry}
          material={part.role === "accent" ? materials.accent : materials.body}
          position={part.position}
          rotation={part.rotation}
          scale={part.scale}
        />
      ))}
    </group>
  );
};

export default ChessPiece3D;
