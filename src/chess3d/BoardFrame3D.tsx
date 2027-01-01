// Beveled wooden/stone/metal chessboard plinth, brass inlay strip, and engraved coordinates.

import React, { useMemo } from "react";
import type { BoardMaterialBundle } from "./materials3d";
import { getCoordLabelTexture } from "./textures3d";
import { BOARD_HALF } from "./cameraPresets";

interface BoardFrame3DProps {
  materials: BoardMaterialBundle;
  showCoordinates: boolean;
  orientation: "w" | "b";
  castReceiveShadow: boolean;
}

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const RANKS = ["1", "2", "3", "4", "5", "6", "7", "8"];

const BoardFrame3D: React.FC<BoardFrame3DProps> = ({
  materials,
  showCoordinates,
  orientation,
  castReceiveShadow,
}) => {
  const frameOuter = BOARD_HALF * 2 + 1.05; // 9.05 units wide
  const trimSize = BOARD_HALF * 2 + 0.14; // 8.14 units inner brass trim
  const trimThickness = 0.055;

  const fileCoords = useMemo(
    () =>
      FILES.map((label, idx) => ({
        label,
        x: idx - 3.5,
        tex: getCoordLabelTexture(label, materials.coordColor),
      })),
    [materials.coordColor]
  );

  const rankCoords = useMemo(
    () =>
      RANKS.map((label, idx) => ({
        label,
        z: 3.5 - idx,
        tex: getCoordLabelTexture(label, materials.coordColor),
      })),
    [materials.coordColor]
  );

  const coordRotY = orientation === "w" ? 0 : Math.PI;

  return (
    <group name="board-frame">
      {/* Main beveled plinth resting underneath the 64 square tiles */}
      <mesh
        position={[0, -0.26, 0]}
        material={materials.frame}
        receiveShadow={castReceiveShadow}
        castShadow={castReceiveShadow}
      >
        <boxGeometry args={[frameOuter, 0.44, frameOuter]} />
      </mesh>

      {/* Recessed lower pedestal tier for heirloom tabletop depth */}
      <mesh
        position={[0, -0.54, 0]}
        material={materials.frame}
        receiveShadow={castReceiveShadow}
        castShadow={castReceiveShadow}
      >
        <boxGeometry args={[frameOuter + 0.28, 0.14, frameOuter + 0.28]} />
      </mesh>

      {/* Flush burnished brass / nickel inlay frame around the playing field */}
      <mesh position={[0, -0.025, -(trimSize / 2)]} material={materials.trim}>
        <boxGeometry args={[trimSize + trimThickness, 0.06, trimThickness]} />
      </mesh>
      <mesh position={[0, -0.025, trimSize / 2]} material={materials.trim}>
        <boxGeometry args={[trimSize + trimThickness, 0.06, trimThickness]} />
      </mesh>
      <mesh position={[-(trimSize / 2), -0.025, 0]} material={materials.trim}>
        <boxGeometry args={[trimThickness, 0.06, trimSize]} />
      </mesh>
      <mesh position={[trimSize / 2, -0.025, 0]} material={materials.trim}>
        <boxGeometry args={[trimThickness, 0.06, trimSize]} />
      </mesh>

      {/* Subtle outer corner brass accents */}
      {[
        [-frameOuter / 2 + 0.06, -frameOuter / 2 + 0.06],
        [frameOuter / 2 - 0.06, -frameOuter / 2 + 0.06],
        [-frameOuter / 2 + 0.06, frameOuter / 2 - 0.06],
        [frameOuter / 2 - 0.06, frameOuter / 2 - 0.06],
      ].map(([cx, cz], i) => (
        <mesh key={i} position={[cx, -0.035, cz]} material={materials.trim}>
          <boxGeometry args={[0.14, 0.02, 0.14]} />
        </mesh>
      ))}

      {/* Engraved algebraic coordinate decals on the flat border top */}
      {showCoordinates && (
        <group name="board-coordinates">
          {fileCoords.map((f) => (
            <React.Fragment key={`f-${f.label}`}>
              <mesh
                position={[f.x, -0.033, 4.29]}
                rotation={[-Math.PI / 2, 0, coordRotY]}
              >
                <planeGeometry args={[0.32, 0.32]} />
                <meshBasicMaterial map={f.tex} transparent opacity={0.86} depthWrite={false} />
              </mesh>
              <mesh
                position={[f.x, -0.033, -4.29]}
                rotation={[-Math.PI / 2, 0, coordRotY]}
              >
                <planeGeometry args={[0.32, 0.32]} />
                <meshBasicMaterial map={f.tex} transparent opacity={0.86} depthWrite={false} />
              </mesh>
            </React.Fragment>
          ))}
          {rankCoords.map((r) => (
            <React.Fragment key={`r-${r.label}`}>
              <mesh
                position={[-4.29, -0.033, r.z]}
                rotation={[-Math.PI / 2, 0, coordRotY]}
              >
                <planeGeometry args={[0.32, 0.32]} />
                <meshBasicMaterial map={r.tex} transparent opacity={0.86} depthWrite={false} />
              </mesh>
              <mesh
                position={[4.29, -0.033, r.z]}
                rotation={[-Math.PI / 2, 0, coordRotY]}
              >
                <planeGeometry args={[0.32, 0.32]} />
                <meshBasicMaterial map={r.tex} transparent opacity={0.86} depthWrite={false} />
              </mesh>
            </React.Fragment>
          ))}
        </group>
      )}
    </group>
  );
};

export default BoardFrame3D;
