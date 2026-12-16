'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Mountain, Play, Loader2, Layers } from 'lucide-react';
import { Dataset, TerrainAnalysisResult } from '@/types/lidar';
import { api } from '@/lib/api';

type TerrainLayer =
  | 'dem'
  | 'dsm'
  | 'dtm'
  | 'slope'
  | 'aspect'
  | 'hillshade'
  | 'classification';

interface TerrainAnalysisSectionProps {
  activeDataset: Dataset | null;
  terrainResult: TerrainAnalysisResult | null;
  onTerrainUpdated: (res: TerrainAnalysisResult) => void;
  onNotify: (
    type: 'success' | 'error' | 'warning' | 'info',
    title: string,
    message: string
  ) => void;
}

function rampColor(t: number, mode: TerrainLayer): [number, number, number] {
  const c = Math.max(0, Math.min(1, t));
  if (mode === 'hillshade') {
    const v = Math.round(c * 255);
    return [v, v, v];
  }
  if (mode === 'slope') {
    // Green -> Yellow -> Red
    if (c < 0.5) {
      const k = c / 0.5;
      return [Math.round(34 + 210 * k), Math.round(197 - 20 * k), Math.round(94 - 70 * k)];
    }
    const k = (c - 0.5) / 0.5;
    return [244, Math.round(177 - 125 * k), Math.round(24 + 40 * k)];
  }
  if (mode === 'aspect') {
    // HSV hue wheel approximation
    const h = c * 6;
    const x = 1 - Math.abs((h % 2) - 1);
    let r = 0, g = 0, b = 0;
    if (h < 1) { r = 1; g = x; }
    else if (h < 2) { r = x; g = 1; }
    else if (h < 3) { g = 1; b = x; }
    else if (h < 4) { g = x; b = 1; }
    else if (h < 5) { r = x; b = 1; }
    else { r = 1; b = x; }
    return [Math.round(r * 235), Math.round(g * 235), Math.round(b * 235)];
  }
  // Elevation DEM/DSM/DTM hypsometric ramp
  if (c < 0.33) {
    const k = c / 0.33;
    return [Math.round(20 + 20 * k), Math.round(80 + 110 * k), Math.round(180 - 40 * k)];
  }
  if (c < 0.66) {
    const k = (c - 0.33) / 0.33;
    return [Math.round(40 + 190 * k), Math.round(190 - 15 * k), Math.round(140 - 100 * k)];
  }
  const k = (c - 0.66) / 0.34;
  return [Math.round(230 + 20 * k), Math.round(175 - 120 * k), Math.round(40 + 20 * k)];
}

export function TerrainAnalysisSection({
  activeDataset,
  terrainResult,
  onTerrainUpdated,
  onNotify,
}: TerrainAnalysisSectionProps) {
  const [gridSize, setGridSize] = useState<number>(64);
  const [running, setRunning] = useState(false);
  const [activeLayer, setActiveLayer] = useState<TerrainLayer>('dem');
  const [showContours, setShowContours] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const handleRun = async () => {
    if (!activeDataset) return;
    setRunning(true);
    try {
      const res = await api.runTerrainAnalysis(activeDataset.id, gridSize);
      onTerrainUpdated(res);
      onNotify(
        'success',
        'Terrain Model Generated',
        `Computed ${gridSize}×${gridSize} DEM/DSM/Slope/Hillshade rasters.`
      );
    } catch (err) {
      onNotify(
        'error',
        'Terrain Analysis Failed',
        err instanceof Error ? err.message : 'Unable to compute terrain rasters.'
      );
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !terrainResult) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { grid } = terrainResult;
    const rows = grid.rows;
    const cols = grid.cols;

    let matrix: number[][] = grid.dem;
    if (activeLayer === 'dsm') matrix = grid.dsm;
    else if (activeLayer === 'dtm') matrix = grid.dtm ?? grid.dem;
    else if (activeLayer === 'slope') matrix = grid.slope_deg;
    else if (activeLayer === 'aspect') matrix = grid.aspect_deg;
    else if (activeLayer === 'hillshade') matrix = grid.hillshade;
    else if (activeLayer === 'classification') matrix = grid.classification_grid;

    let vMin = Infinity;
    let vMax = -Infinity;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = matrix[r][c];
        if (v < vMin) vMin = v;
        if (v > vMax) vMax = v;
      }
    }
    const span = Math.max(vMax - vMin, 1e-5);

    const w = canvas.width;
    const h = canvas.height;
    const cellW = w / cols;
    const cellH = h / rows;

    ctx.clearRect(0, 0, w, h);

    const classPalette: Record<number, string> = {
      0: '#22c55e', // Flat Ground
      1: '#eab308', // Moderate Slope
      2: '#ef4444', // Steep Terrain
      3: '#38bdf8', // Canopy / Structures
    };

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const val = matrix[r][c];
        const drawY = h - (r + 1) * cellH; // Flip Y so North is up
        if (activeLayer === 'classification') {
          ctx.fillStyle = classPalette[Math.round(val)] || '#64748b';
        } else {
          const norm =
            activeLayer === 'hillshade'
              ? val / 255
              : activeLayer === 'aspect'
              ? val / 360
              : (val - vMin) / span;
          const [R, G, B] = rampColor(norm, activeLayer);
          ctx.fillStyle = `rgb(${R},${G},${B})`;
        }
        ctx.fillRect(c * cellW, drawY, Math.ceil(cellW), Math.ceil(cellH));
      }
    }

    // Draw elevation contour segments
    if (showContours && grid.contours && grid.contours.length > 0) {
      const xSpan = Math.max(grid.max_x - grid.min_x, 1);
      const ySpan = Math.max(grid.max_y - grid.min_y, 1);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.lineWidth = 1.1;

      for (const level of grid.contours) {
        ctx.beginPath();
        for (const seg of level.segments) {
          const [[x0, y0], [x1, y1]] = seg;
          const px0 = ((x0 - grid.min_x) / xSpan) * w;
          const py0 = h - ((y0 - grid.min_y) / ySpan) * h;
          const px1 = ((x1 - grid.min_x) / xSpan) * w;
          const py1 = h - ((y1 - grid.min_y) / ySpan) * h;
          ctx.moveTo(px0, py0);
          ctx.lineTo(px1, py1);
        }
        ctx.stroke();
      }
    }
  }, [terrainResult, activeLayer, showContours]);

  if (!activeDataset) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-obsidian-900">
        <Mountain className="mx-auto h-10 w-10 text-slate-400" />
        <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
          Select or upload a LiDAR dataset to generate Terrain Models.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Control Header */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-obsidian-900 sm:flex-row sm:items-center">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Digital Elevation, Surface & Terrain Modeling
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Generates DEM, DSM, DTM (when ground points support it), slope, aspect, hillshade, and contour lines.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={gridSize}
            onChange={(e) => setGridSize(Number(e.target.value))}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value={32}>32 × 32 Grid (Fast)</option>
            <option value={64}>64 × 64 Grid (Standard)</option>
            <option value={96}>96 × 96 Grid (High-Res)</option>
          </select>

          <button
            type="button"
            disabled={running}
            onClick={handleRun}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
          >
            {running ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            {running ? 'Computing Rasters...' : 'Analyze Terrain'}
          </button>
        </div>
      </div>

      {terrainResult && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Interactive 2D Raster Canvas */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-obsidian-900 lg:col-span-7">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['dem', 'DEM'],
                    ['dsm', 'DSM'],
                    ['dtm', terrainResult.dtm_supported ? 'DTM' : 'DTM (N/A)'],
                    ['slope', 'Slope (°)'],
                    ['aspect', 'Aspect (°)'],
                    ['hillshade', 'Hillshade'],
                    ['classification', 'Classification'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    disabled={id === 'dtm' && !terrainResult.dtm_supported}
                    onClick={() => setActiveLayer(id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium disabled:opacity-40 ${
                      activeLayer === id
                        ? 'bg-cyan-500 text-slate-950'
                        : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={showContours}
                  onChange={(e) => setShowContours(e.target.checked)}
                  className="accent-cyan-500"
                />
                Contours
              </label>
            </div>

            <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-950 dark:border-slate-800">
              <canvas
                ref={canvasRef}
                width={560}
                height={420}
                className="h-auto w-full"
              />
            </div>

            {activeLayer === 'classification' && (
              <div className="mt-3 flex flex-wrap gap-3 text-[11px]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#22c55e]" /> Flat Ground
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#eab308]" /> Moderate Slope
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#ef4444]" /> Steep Terrain
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#38bdf8]" /> Elevated Canopy / Structures
                </span>
              </div>
            )}
          </div>

          {/* Terrain Statistics */}
          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-obsidian-900">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-amber-500" />
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Elevation & Slope Telemetry
                </h4>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
                  <p className="text-slate-500 dark:text-slate-400">Min / Max Z</p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {terrainResult.elevation_stats.min_elevation_m}m /{' '}
                    {terrainResult.elevation_stats.max_elevation_m}m
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
                  <p className="text-slate-500 dark:text-slate-400">Total Relief</p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {terrainResult.elevation_stats.relief_m} m
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
                  <p className="text-slate-500 dark:text-slate-400">Mean ± Std Z</p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {terrainResult.elevation_stats.mean_elevation_m} ±{' '}
                    {terrainResult.elevation_stats.std_elevation_m} m
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
                  <p className="text-slate-500 dark:text-slate-400">Mean / Max Slope</p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {terrainResult.elevation_stats.mean_slope_deg}° /{' '}
                    {terrainResult.elevation_stats.max_slope_deg}°
                  </p>
                </div>
              </div>

              <div className="mt-4 space-y-2 text-xs">
                <p className="font-medium text-slate-700 dark:text-slate-300">
                  Slope Grade Distribution
                </p>
                <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="bg-emerald-500"
                    style={{ width: `${terrainResult.elevation_stats.flat_area_pct}%` }}
                  />
                  <div
                    className="bg-amber-500"
                    style={{
                      width: `${terrainResult.elevation_stats.moderate_slope_pct}%`,
                    }}
                  />
                  <div
                    className="bg-rose-500"
                    style={{ width: `${terrainResult.elevation_stats.steep_area_pct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Flat (&lt;5°): {terrainResult.elevation_stats.flat_area_pct}%</span>
                  <span>Mod: {terrainResult.elevation_stats.moderate_slope_pct}%</span>
                  <span>Steep (&gt;20°): {terrainResult.elevation_stats.steep_area_pct}%</span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-obsidian-900">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Terrain Surface Classification
              </h4>
              <div className="mt-3 space-y-2 text-xs">
                {Object.entries(terrainResult.terrain_classes).map(([cls, cells]) => {
                  const total = terrainResult.grid.rows * terrainResult.grid.cols;
                  const pct = ((cells / Math.max(total, 1)) * 100).toFixed(1);
                  return (
                    <div key={cls} className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">{cls}</span>
                      <span className="font-mono text-slate-900 dark:text-slate-100">
                        {cells} cells ({pct}%)
                      </span>
                    </div>
                  );
                })}
                <div className="border-t border-slate-200 pt-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  Grid Resolution: {terrainResult.grid.resolution_m} m/cell · Ground Ratio:{' '}
                  {(terrainResult.ground_point_ratio * 100).toFixed(1)}% · DTM:{' '}
                  {terrainResult.dtm_supported ? 'Supported' : 'Insufficient ground classification'}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
