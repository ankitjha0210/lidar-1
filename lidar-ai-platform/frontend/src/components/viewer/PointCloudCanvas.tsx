'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, ThreeEvent, useThree } from '@react-three/fiber';
import { OrbitControls, Line } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import {
  BoundingBox3D,
  DetectedObject,
  PointCloudPreviewData,
  ViewerSettings,
} from '@/types/lidar';

export type CameraPreset = 'iso' | 'top' | 'front' | 'side';

interface PointCloudCanvasProps {
  preview: PointCloudPreviewData | null;
  livePoints?: number[]; // optional flat [x,y,z,...] from live LiDAR stream
  settings: ViewerSettings;
  detectedObjects?: DetectedObject[];
  selectedObjectId?: string | null;
  cameraPreset: CameraPreset;
  cameraTrigger: number;
  pickedPoints?: Array<[number, number, number]>;
  measurementMode?: boolean;
  onPickPoint?: (pt: [number, number, number]) => void;
  onHoverPoint?: (pt: [number, number, number] | null) => void;
  reconstructionMesh?: {
    vertices: number[];
    indices: number[];
    normals: number[];
  } | null;
  showMeshOverlay?: boolean;
}

function hypsometricColor(t: number): [number, number, number] {
  // Engineering elevation ramp: deep blue -> cyan -> emerald -> amber -> crimson
  const c = Math.max(0, Math.min(1, t));
  if (c < 0.25) {
    const k = c / 0.25;
    return [0.08, 0.25 + 0.55 * k, 0.75 + 0.2 * k];
  }
  if (c < 0.5) {
    const k = (c - 0.25) / 0.25;
    return [0.08 + 0.1 * k, 0.8 + 0.05 * k, 0.95 - 0.55 * k];
  }
  if (c < 0.75) {
    const k = (c - 0.5) / 0.25;
    return [0.18 + 0.78 * k, 0.85 - 0.2 * k, 0.4 - 0.3 * k];
  }
  const k = (c - 0.75) / 0.25;
  return [0.96 - 0.04 * k, 0.65 - 0.45 * k, 0.1 + 0.15 * k];
}

const CATEGORY_COLORS: Record<string, string> = {
  Building: '#38bdf8',
  Tree: '#22c55e',
  Road: '#94a3b8',
  Vehicle: '#f59e0b',
  Person: '#ec4899',
  Pole: '#a855f7',
  Bridge: '#06b6d4',
  Rock: '#a16207',
  'Terrain Obstacle': '#ef4444',
};

function CameraController({
  bbox,
  preset,
  trigger,
}: {
  bbox: BoundingBox3D | null;
  preset: CameraPreset;
  trigger: number;
}) {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;

    const span = bbox
      ? Math.max(bbox.size_x, bbox.size_y, bbox.size_z, 10)
      : 40;
    const dist = span * 1.15;

    if (preset === 'top') {
      camera.position.set(0, dist * 1.25, 0.01);
    } else if (preset === 'front') {
      camera.position.set(0, span * 0.25, dist);
    } else if (preset === 'side') {
      camera.position.set(dist, span * 0.25, 0);
    } else {
      camera.position.set(dist * 0.75, dist * 0.6, dist * 0.75);
    }

    controls.target.set(0, 0, 0);
    controls.update();
  }, [bbox, preset, trigger, camera]);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      minDistance={1}
      maxDistance={5000}
    />
  );
}

function PointCloudObject({
  preview,
  livePoints,
  settings,
  centerOffset,
  measurementMode,
  onPickPoint,
  onHoverPoint,
}: {
  preview: PointCloudPreviewData | null;
  livePoints?: number[];
  settings: ViewerSettings;
  centerOffset: [number, number, number];
  measurementMode?: boolean;
  onPickPoint?: (pt: [number, number, number]) => void;
  onHoverPoint?: (pt: [number, number, number] | null) => void;
}) {
  const geometryRef = useRef<THREE.BufferGeometry | null>(null);

  const geometry = useMemo(() => {
    const srcPositions =
      livePoints && livePoints.length >= 3
        ? livePoints
        : preview?.positions || [];
    const n = Math.floor(srcPositions.length / 3);
    const geom = new THREE.BufferGeometry();

    if (n === 0) {
      geom.setAttribute(
        'position',
        new THREE.Float32BufferAttribute([], 3)
      );
      return geom;
    }

    const posArr = new Float32Array(n * 3);
    const colArr = new Float32Array(n * 3);

    const [cx, cy, cz] = centerOffset;
    const minZ = preview?.bounding_box?.min_z ?? 0;
    const maxZ = preview?.bounding_box?.max_z ?? 10;
    const zRange = Math.max(maxZ - minZ, 0.001);

    const srcColors =
      !livePoints && preview?.colors && preview.colors.length === n * 3
        ? preview.colors
        : null;
    const srcIntensity =
      !livePoints && preview?.intensities && preview.intensities.length === n
        ? preview.intensities
        : null;

    for (let i = 0; i < n; i++) {
      const lx = srcPositions[i * 3];
      const ly = srcPositions[i * 3 + 1];
      const lz = srcPositions[i * 3 + 2];

      // Convert LiDAR (X East, Y North, Z Up) -> Three.js (X, Y Up, -Y North) centered at origin
      posArr[i * 3] = lx - cx;
      posArr[i * 3 + 1] = lz - cz;
      posArr[i * 3 + 2] = -(ly - cy);

      if (settings.colorMode === 'rgb' && srcColors) {
        colArr[i * 3] = srcColors[i * 3];
        colArr[i * 3 + 1] = srcColors[i * 3 + 1];
        colArr[i * 3 + 2] = srcColors[i * 3 + 2];
      } else if (settings.colorMode === 'intensity' && srcIntensity) {
        const v = Math.max(0.08, Math.min(1, srcIntensity[i]));
        colArr[i * 3] = v;
        colArr[i * 3 + 1] = v * 0.95;
        colArr[i * 3 + 2] = v * 0.85;
      } else {
        const t = (lz - minZ) / zRange;
        const [r, g, b] = hypsometricColor(t);
        colArr[i * 3] = r;
        colArr[i * 3 + 1] = g;
        colArr[i * 3 + 2] = b;
      }
    }

    geom.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    geom.computeBoundingSphere();
    return geom;
  }, [preview, livePoints, settings.colorMode, centerOffset]);

  useEffect(() => {
    const prev = geometryRef.current;
    geometryRef.current = geometry;
    return () => {
      if (prev && prev !== geometry) {
        prev.dispose();
      }
    };
  }, [geometry]);

  useEffect(() => {
    return () => {
      geometryRef.current?.dispose();
    };
  }, []);

  const toWorldLidar = (p: THREE.Vector3): [number, number, number] => {
    const [cx, cy, cz] = centerOffset;
    return [
      Number((p.x + cx).toFixed(3)),
      Number((-p.z + cy).toFixed(3)),
      Number((p.y + cz).toFixed(3)),
    ];
  };

  const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
    if (!onHoverPoint) return;
    if (e.point) {
      onHoverPoint(toWorldLidar(e.point));
    }
  };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (!measurementMode || !onPickPoint) return;
    e.stopPropagation();
    if (e.point) {
      onPickPoint(toWorldLidar(e.point));
    }
  };

  return (
    <points
      geometry={geometry}
      onPointerMove={handlePointerMove}
      onPointerOut={() => onHoverPoint?.(null)}
      onClick={handleClick}
    >
      <pointsMaterial
        size={settings.pointSize}
        vertexColors
        sizeAttenuation
        transparent={false}
      />
    </points>
  );
}

function BoundingBoxWireframe({
  obj,
  centerOffset,
  selected,
}: {
  obj: DetectedObject;
  centerOffset: [number, number, number];
  selected: boolean;
}) {
  const [cx, cy, cz] = centerOffset;
  const [ox, oy, oz] = obj.center;
  const [sx, sy, sz] = obj.dimensions;
  const color = selected
    ? '#ffffff'
    : CATEGORY_COLORS[obj.category] || '#22d3ee';

  const pos: [number, number, number] = [ox - cx, oz - cz, -(oy - cy)];

  return (
    <mesh position={pos}>
      <boxGeometry args={[Math.max(sx, 0.2), Math.max(sz, 0.2), Math.max(sy, 0.2)]} />
      <meshBasicMaterial color={color} wireframe transparent opacity={selected ? 1 : 0.75} />
    </mesh>
  );
}

function MeshOverlay({
  meshData,
  centerOffset,
}: {
  meshData: { vertices: number[]; indices: number[]; normals: number[] };
  centerOffset: [number, number, number];
}) {
  const geometry = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    const [cx, cy, cz] = centerOffset;
    const n = Math.floor(meshData.vertices.length / 3);
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const lx = meshData.vertices[i * 3];
      const ly = meshData.vertices[i * 3 + 1];
      const lz = meshData.vertices[i * 3 + 2];
      pos[i * 3] = lx - cx;
      pos[i * 3 + 1] = lz - cz;
      pos[i * 3 + 2] = -(ly - cy);
    }
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if (meshData.indices.length > 0) {
      geom.setIndex(meshData.indices);
    }
    geom.computeVertexNormals();
    return geom;
  }, [meshData, centerOffset]);

  useEffect(() => {
    return () => geometry.dispose();
  }, [geometry]);

  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial
        color="#38bdf8"
        roughness={0.55}
        metalness={0.1}
        transparent
        opacity={0.78}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

export function PointCloudCanvas({
  preview,
  livePoints,
  settings,
  detectedObjects = [],
  selectedObjectId = null,
  cameraPreset,
  cameraTrigger,
  pickedPoints = [],
  measurementMode = false,
  onPickPoint,
  onHoverPoint,
  reconstructionMesh = null,
  showMeshOverlay = false,
}: PointCloudCanvasProps) {
  const [webglError, setWebglError] = useState<string | null>(null);

  const centerOffset = useMemo<[number, number, number]>(() => {
    if (preview?.bounding_box?.center) {
      return preview.bounding_box.center;
    }
    return [0, 0, 0];
  }, [preview]);

  const gridSize = useMemo(() => {
    if (!preview?.bounding_box) return 100;
    return Math.max(
      40,
      Math.ceil(Math.max(preview.bounding_box.size_x, preview.bounding_box.size_y) * 1.5)
    );
  }, [preview]);

  const pickedThreePoints = useMemo(() => {
    const [cx, cy, cz] = centerOffset;
    return pickedPoints.map(
      ([x, y, z]) => [x - cx, z - cz, -(y - cy)] as [number, number, number]
    );
  }, [pickedPoints, centerOffset]);

  if (webglError) {
    return (
      <div className="flex h-full items-center justify-center rounded-xl border border-rose-500/40 bg-slate-950 p-6 text-center text-sm text-rose-300">
        WebGL Renderer Error: {webglError}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
      <Canvas
        camera={{ fov: 50, near: 0.1, far: 15000, position: [45, 35, 45] }}
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        style={{ background: settings.backgroundColor }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener('webglcontextlost', (e) => {
            e.preventDefault();
            setWebglError('WebGL context lost due to GPU resource pressure.');
          });
        }}
      >
        <ambientLight intensity={0.7} />
        <directionalLight position={[40, 80, 40]} intensity={1.1} />

        <CameraController
          bbox={preview?.bounding_box ?? null}
          preset={cameraPreset}
          trigger={cameraTrigger}
        />

        {settings.showGrid && (
          <gridHelper
            args={[gridSize, 32, '#1e293b', '#0f172a']}
            position={[0, -0.05, 0]}
          />
        )}

        {settings.showAxes && <axesHelper args={[Math.min(gridSize * 0.25, 25)]} />}

        <PointCloudObject
          preview={preview}
          livePoints={livePoints}
          settings={settings}
          centerOffset={centerOffset}
          measurementMode={measurementMode}
          onPickPoint={onPickPoint}
          onHoverPoint={onHoverPoint}
        />

        {settings.showBoundingBoxes &&
          detectedObjects.map((obj) => (
            <BoundingBoxWireframe
              key={obj.id}
              obj={obj}
              centerOffset={centerOffset}
              selected={obj.id === selectedObjectId}
            />
          ))}

        {showMeshOverlay && reconstructionMesh && (
          <MeshOverlay
            meshData={reconstructionMesh}
            centerOffset={centerOffset}
          />
        )}

        {pickedThreePoints.map((p, idx) => (
          <mesh key={idx} position={p}>
            <sphereGeometry args={[0.35, 16, 16]} />
            <meshBasicMaterial color="#f43f5e" />
          </mesh>
        ))}

        {pickedThreePoints.length >= 2 && (
          <Line
            points={pickedThreePoints}
            color="#f43f5e"
            lineWidth={2}
          />
        )}
      </Canvas>
    </div>
  );
}
