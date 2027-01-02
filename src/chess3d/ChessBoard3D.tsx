// Interactive Lazy-Loaded 3D Chessboard powered by Three.js + React Three Fiber v8.
// Uses `frameloop="demand"` for near-zero idle GPU usage, shared procedural PBR assets,
// adaptive quality tiers, studio Lightformer reflections (zero external HDRI downloads),
// smooth parabolic move animations, OrbitControls, and automatic WebGL -> 2D fallback.

import React, { Component, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Lightformer, OrbitControls } from "@react-three/drei";
import { Chess } from "chess.js";
import type { Square } from "chess.js";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import BoardFrame3D from "./BoardFrame3D";
import ChessPiece3D, { CapturedPieceGhost3D } from "./ChessPiece3D";
import {
  getCameraPreset,
  getFittedCameraPreset,
  getPresetPositionForOrientation,
  isDarkSquare,
  resolveQualityTier,
  squareToWorld,
} from "./cameraPresets";
import { getBoardMaterials } from "./materials3d";
import type { CameraPresetId, ChessBoard3DProps } from "./types3d";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const RANKS = ["1", "2", "3", "4", "5", "6", "7", "8"];

const ALL_SQUARES: string[] = [];
for (const r of RANKS) {
  for (const f of FILES) {
    ALL_SQUARES.push(`${f}${r}`);
  }
}

/** Smoothly eases the camera to the chosen preset or White/Black orientation on demand. */
const CameraRig: React.FC<{
  preset: CameraPresetId;
  orientation: "w" | "b";
  resetTick: number;
  animations: boolean;
}> = ({ preset, orientation, resetTick, animations }) => {
  const { camera, size, invalidate } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const goalPos = useRef(new THREE.Vector3(...getPresetPositionForOrientation(preset, orientation)));
  const goalTarget = useRef(new THREE.Vector3(...getCameraPreset(preset).target));
  const transitionActive = useRef(false);
  const lastSize = useRef("");
  const fitted = useMemo(() => getFittedCameraPreset(preset, orientation, size.width / Math.max(1, size.height)), [preset, orientation, size.width, size.height]);

  useEffect(() => {
    const sizeKey = `${size.width}x${size.height}`;
    const resized = lastSize.current !== sizeKey;
    lastSize.current = sizeKey;
    goalPos.current.set(...fitted.position);
    goalTarget.current.set(...fitted.target);
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const pCam = camera as THREE.PerspectiveCamera;
      pCam.fov = fitted.fov;
      pCam.far = Math.max(80, fitted.distance * 2 + 15);
      pCam.updateProjectionMatrix();
    }
    // Snap on resize (including fullscreen) so the board never settles clipped.
    if (!animations || resized) {
      camera.position.copy(goalPos.current);
      camera.lookAt(goalTarget.current);
      if (controlsRef.current) {
        controlsRef.current.target.copy(goalTarget.current);
        controlsRef.current.update();
      }
      transitionActive.current = false;
    } else {
      transitionActive.current = true;
    }
    invalidate();
  }, [fitted, resetTick, animations, camera, size.width, size.height, invalidate]);

  useFrame((_, delta) => {
    if (!transitionActive.current || !controlsRef.current) return;
    const alpha = Math.min(1, delta * 6.5);
    camera.position.lerp(goalPos.current, alpha);
    controlsRef.current.target.lerp(goalTarget.current, alpha);
    controlsRef.current.update();
    if (
      camera.position.distanceTo(goalPos.current) < 0.03 &&
      controlsRef.current.target.distanceTo(goalTarget.current) < 0.02
    ) {
      camera.position.copy(goalPos.current);
      controlsRef.current.target.copy(goalTarget.current);
      controlsRef.current.update();
      transitionActive.current = false;
    } else {
      invalidate();
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      minDistance={5.2}
      maxDistance={Math.max(18, fitted.distance * 1.4)}
      maxPolarAngle={Math.PI / 2.12}
      minPolarAngle={0.05}
      onStart={() => {
        transitionActive.current = false;
      }}
      onChange={() => invalidate()}
    />
  );
};

interface SceneContentProps extends ChessBoard3DProps {
  resetTick: number;
  selected: string | null;
  hovered: string | null;
  onSelectSquare: (sq: string) => void;
  onHoverSquare: (sq: string | null) => void;
}

const SceneContent: React.FC<SceneContentProps> = ({
  fen,
  lastMoveSquares,
  checkedSquare,
  motionMove,
  animations = true,
  showCoordinates = true,
  showLastMove = true,
  showLegalMoves = false,
  hintMove = null,
  boardTheme,
  pieceStyle,
  orientation,
  cameraPreset,
  quality,
  resetTick,
  selected,
  hovered,
  onSelectSquare,
  onHoverSquare,
}) => {
  const effectiveQuality = useMemo(() => resolveQualityTier(quality), [quality]);
  const boardMats = useMemo(
    () => getBoardMaterials(boardTheme, effectiveQuality.clearcoat),
    [boardTheme, effectiveQuality.clearcoat]
  );

  const chess = useMemo(() => {
    const c = new Chess();
    try {
      c.load(fen);
    } catch {
      // keep valid starting position if malformed
    }
    return c;
  }, [fen]);

  const legalDestinations = useMemo(() => {
    if (!selected) return new Set<string>();
    return new Set(
      chess
        .moves({ square: selected as Square, verbose: true })
        .map((m) => m.to)
    );
  }, [chess, selected]);

  // Identify castling rook animation alongside king animation
  const castleRookMove = useMemo(() => {
    if (!motionMove) return null;
    if (motionMove.flags.includes("k")) {
      return motionMove.color === "w" ? { from: "h1", to: "f1" } : { from: "h8", to: "f8" };
    }
    if (motionMove.flags.includes("q")) {
      return motionMove.color === "w" ? { from: "a1", to: "d1" } : { from: "a8", to: "d8" };
    }
    return null;
  }, [motionMove]);

  const pieces = useMemo(() => {
    const list: Array<{ key: string; type: "p" | "n" | "b" | "r" | "q" | "k"; color: "w" | "b"; square: string }> = [];
    for (const row of chess.board()) {
      for (const p of row) {
        if (p) {
          list.push({
            key: `${p.color}-${p.type}-${p.square}`,
            type: p.type,
            color: p.color,
            square: p.square,
          });
        }
      }
    }
    return list;
  }, [chess]);

  return (
    <>
      <CameraRig
        preset={cameraPreset}
        orientation={orientation}
        resetTick={resetTick}
        animations={animations}
      />

      {/* Studio 3-point lighting with warm key, cool fill, and gleaming rim highlight for dark pieces */}
      <hemisphereLight args={["#faf6f0", "#302419", effectiveQuality.environment ? 0.72 : 1.08]} />
      <directionalLight
        position={[7.0, 12.0, 6.4]}
        intensity={effectiveQuality.environment ? 2.25 : 1.9}
        color="#fff6e4"
        castShadow={effectiveQuality.shadows}
        shadow-mapSize={[effectiveQuality.shadowMapSize, effectiveQuality.shadowMapSize]}
        shadow-camera-left={-6.5}
        shadow-camera-right={6.5}
        shadow-camera-top={6.5}
        shadow-camera-bottom={-6.5}
        shadow-camera-near={1}
        shadow-camera-far={28}
        shadow-bias={-0.0004}
        shadow-normalBias={0.022}
      />
      <directionalLight position={[-7.2, 5.8, -7.6]} intensity={1.08} color="#f5cf8f" />
      <directionalLight position={[5.2, 4.2, -6.8]} intensity={0.62} color="#a9cbf2" />

      {/* Procedural softbox reflections (zero external HDRI download!) */}
      {effectiveQuality.environment && (
        <Environment resolution={128} frames={1}>
          <Lightformer form="rect" intensity={2.5} color="#fff5e0" position={[0, 8, 2]} rotation={[Math.PI / 2, 0, 0]} scale={[12, 8, 1]} />
          <Lightformer form="rect" intensity={1.35} color="#e2edfb" position={[-8, 4.5, -4]} rotation={[0, Math.PI / 3, 0]} scale={[8, 6, 1]} />
          <Lightformer form="ring" intensity={1.85} color="#f5ca7a" position={[7, 5, -5]} rotation={[0, -Math.PI / 3, 0]} scale={5} />
        </Environment>
      )}

      {/* Grounded contact shadow beneath the heirloom plinth */}
      {effectiveQuality.shadows && (
        <ContactShadows
          position={[0, -0.62, 0]}
          opacity={0.46}
          scale={15}
          blur={2.2}
          far={4}
          resolution={256}
          frames={1}
        />
      )}

      <BoardFrame3D
        materials={boardMats}
        showCoordinates={showCoordinates}
        orientation={orientation}
        castReceiveShadow={effectiveQuality.shadows}
      />

      {/* 64 Interactive Board Squares */}
      <group name="board-squares">
        {ALL_SQUARES.map((sq) => {
          const [x, z] = squareToWorld(sq);
          const dark = isDarkSquare(sq);
          const isSelected = selected === sq;
          const isLast = showLastMove && (lastMoveSquares?.from === sq || lastMoveSquares?.to === sq);
          const isCheck = checkedSquare === sq;
          const isHint = hintMove && (hintMove.from === sq || hintMove.to === sq);
          const isHovered = hovered === sq;
          const isLegal = legalDestinations.has(sq);

          return (
            <group key={sq} position={[x, 0, z]}>
              <mesh
                position={[0, -0.05, 0]}
                material={dark ? boardMats.darkSquare : boardMats.lightSquare}
                receiveShadow={effectiveQuality.shadows}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectSquare(sq);
                }}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  onHoverSquare(sq);
                }}
                onPointerOut={(e) => {
                  e.stopPropagation();
                  onHoverSquare(null);
                }}
              >
                <boxGeometry args={[1, 0.1, 1]} />
              </mesh>

              {/* Status highlight overlays flush on tile surface */}
              {isLast && (
                <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[0.98, 0.98]} />
                  <meshBasicMaterial color="#d4a02a" transparent opacity={0.38} depthWrite={false} />
                </mesh>
              )}
              {isHint && (
                <mesh position={[0, 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[0.94, 0.94]} />
                  <meshBasicMaterial color="#2da88e" transparent opacity={0.44} depthWrite={false} />
                </mesh>
              )}
              {isSelected && (
                <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[0.37, 0.47, 32]} />
                  <meshBasicMaterial color="#f59e0b" transparent opacity={0.92} depthWrite={false} />
                </mesh>
              )}
              {isCheck && (
                <mesh position={[0, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[0.22, 0.48, 32]} />
                  <meshBasicMaterial color="#ef4444" transparent opacity={0.78} depthWrite={false} />
                </mesh>
              )}
              {isHovered && !isSelected && (
                <mesh position={[0, 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[0.42, 0.48, 4]} />
                  <meshBasicMaterial color="#ffffff" transparent opacity={0.4} depthWrite={false} />
                </mesh>
              )}
              {isLegal && (showLegalMoves || Boolean(selected)) && (
                chess.get(sq as Square) ? (
                  <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                    <ringGeometry args={[0.34, 0.44, 32]} />
                    <meshBasicMaterial color="#26b394" transparent opacity={0.78} depthWrite={false} />
                  </mesh>
                ) : (
                  <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                    <circleGeometry args={[0.14, 24]} />
                    <meshBasicMaterial color="#26b394" transparent opacity={0.72} depthWrite={false} />
                  </mesh>
                )
              )}
            </group>
          );
        })}
      </group>

      {/* Active Chess Pieces */}
      <group name="chess-pieces">
        {pieces.map((p) => {
          const animateFrom =
            motionMove && motionMove.to === p.square
              ? motionMove.from
              : castleRookMove && castleRookMove.to === p.square
                ? castleRookMove.from
                : undefined;
          return (
            <ChessPiece3D
              key={p.key}
              id={p.key}
              type={p.type}
              color={p.color}
              square={p.square}
              animateFrom={animateFrom}
              pieceStyle={pieceStyle}
              clearcoat={effectiveQuality.clearcoat}
              castReceiveShadow={effectiveQuality.shadows}
              selected={selected === p.square}
              hovered={hovered === p.square}
              animations={animations}
              onSelect={onSelectSquare}
              onHover={onHoverSquare}
            />
          );
        })}
      </group>

      {/* Subtle capture shrink animation ghost */}
      {animations && motionMove?.captured && (
        <CapturedPieceGhost3D
          key={`cap-${motionMove.from}-${motionMove.to}-${fen}`}
          type={motionMove.captured}
          color={motionMove.color === "w" ? "b" : "w"}
          square={motionMove.to}
          pieceStyle={pieceStyle}
          clearcoat={effectiveQuality.clearcoat}
        />
      )}
    </>
  );
};

class WebGLErrorBoundary extends Component<
  { children: React.ReactNode; onError: (reason: string) => void },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(err: Error) {
    this.props.onError(err.message || "WebGL rendering failed");
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="vc-3d-fallback" role="status">
          3D view unavailable on this device. Switching to accessible 2D board...
        </div>
      );
    }
    return this.props.children;
  }
}

const ChessBoard3D: React.FC<ChessBoard3DProps> = (props) => {
  const { fen, onMove, orientation, cameraPreset, quality, onWebGLFallback } = props;
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [resetTick, setResetTick] = useState(0);
  const [contextLost, setContextLost] = useState(false);

  const effectiveQuality = useMemo(() => resolveQualityTier(quality), [quality]);
  const initialPos = useMemo(
    () => getPresetPositionForOrientation(cameraPreset, orientation),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Clear selection cleanly whenever position changes
  useEffect(() => {
    setSelected(null);
  }, [fen]);

  const handleSelectSquare = (sq: string) => {
    const chess = new Chess();
    try {
      chess.load(fen);
    } catch {
      return;
    }

    if (selected === sq) {
      setSelected(null);
      return;
    }

    if (selected) {
      const legal = chess
        .moves({ square: selected as Square, verbose: true })
        .some((m) => m.to === sq);
      if (legal) {
        onMove(selected, sq);
        setSelected(null);
        return;
      }
    }

    const piece = chess.get(sq as Square);
    if (piece && piece.color === chess.turn()) {
      setSelected(sq);
    } else {
      setSelected(null);
    }
  };

  if (contextLost) {
    return (
      <div className="vc-3d-fallback" role="status">
        WebGL context lost — please switch to 2D board.
      </div>
    );
  }

  return (
    <WebGLErrorBoundary onError={(msg) => onWebGLFallback?.(msg)}>
      <div
        className="vc-board-3d-container"
        data-quality-tier={effectiveQuality.tier}
        data-camera-preset={cameraPreset}
        role="region"
        aria-label="Interactive 3D Chessboard. Drag to rotate, scroll to zoom, or switch to 2D for keyboard arrow navigation."
      >
        <Canvas
          frameloop="demand"
          resize={{ scroll: false, debounce: 50 }}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
          shadows={effectiveQuality.shadows}
          dpr={effectiveQuality.dpr}
          camera={{
            position: initialPos,
            fov: getCameraPreset(cameraPreset).fov,
            near: 0.2,
            far: 60,
          }}
          gl={{
            antialias: effectiveQuality.antialias,
            powerPreference: "high-performance",
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.08,
          }}
          onCreated={({ gl }) => {
            gl.domElement.addEventListener("webglcontextlost", (e) => {
              e.preventDefault();
              setContextLost(true);
              onWebGLFallback?.("WebGL context lost");
            });
          }}
          onPointerMissed={() => setSelected(null)}
        >
          <SceneContent
            {...props}
            resetTick={resetTick}
            selected={selected}
            hovered={hovered}
            onSelectSquare={handleSelectSquare}
            onHoverSquare={setHovered}
          />
        </Canvas>
        <button
          type="button"
          className="vc-3d-reset-btn"
          onClick={() => setResetTick((t) => t + 1)}
          title="Recenter 3D camera"
          aria-label="Recenter 3D camera"
        >
          ↺ Reset Camera
        </button>
      </div>
    </WebGLErrorBoundary>
  );
};

export default ChessBoard3D;

