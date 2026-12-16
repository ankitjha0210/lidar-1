'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  RotateCcw,
  Grid,
  Compass,
  Box,
  Layers,
  Palette,
  Loader2,
  AlertCircle,
  Crosshair,
} from 'lucide-react';
import {
  Dataset,
  DetectedObject,
  PointCloudPreviewData,
  ViewerSettings,
} from '@/types/lidar';
import { api } from '@/lib/api';
import { CameraPreset, PointCloudCanvas } from '@/components/viewer/PointCloudCanvas';

interface PointCloudViewerSectionProps {
  activeDataset: Dataset | null;
  settings: ViewerSettings;
  onUpdateSettings: (next: ViewerSettings) => void;
  detectedObjects: DetectedObject[];
  onNavigateToDatasets: () => void;
}

export function PointCloudViewerSection({
  activeDataset,
  settings,
  onUpdateSettings,
  detectedObjects,
  onNavigateToDatasets,
}: PointCloudViewerSectionProps) {
  const [preview, setPreview] = useState<PointCloudPreviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('iso');
  const [cameraTrigger, setCameraTrigger] = useState(0);
  const [hoverCoord, setHoverCoord] = useState<[number, number, number] | null>(
    null
  );

  const loadPoints = useCallback(async () => {
    if (!activeDataset) {
      setPreview(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await api.getPointCloudPreview(
        activeDataset.id,
        settings.maxRenderPoints
      );
      setPreview(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load point cloud data.'
      );
      setPreview(null);
    } finally {
      setLoading(false);
    }
  }, [activeDataset, settings.maxRenderPoints]);

  useEffect(() => {
    loadPoints();
  }, [loadPoints]);

  const setPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    setCameraTrigger((t) => t + 1);
  };

  if (!activeDataset) {
    return (
      <div className="flex h-[540px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-obsidian-900">
        <Box className="h-12 w-12 text-slate-400" />
        <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
          No Active LiDAR Dataset Selected
        </h3>
        <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
          Upload a PLY, LAS, LAZ, XYZ, or PCD point cloud file—or load a sample LiDAR survey—to inspect it in the 3D WebGL workspace.
        </p>
        <button
          type="button"
          onClick={onNavigateToDatasets}
          className="mt-4 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
        >
          Go to Dataset Management
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-obsidian-900">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Camera:
          </span>
          {(
            [
              ['iso', 'Isometric'],
              ['top', 'Top (Nadir)'],
              ['front', 'Front'],
              ['side', 'Side'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setPreset(id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                cameraPreset === id
                  ? 'bg-cyan-500/20 text-cyan-600 dark:text-cyan-300'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setPreset('iso')}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Color mode */}
          <div className="flex items-center gap-1.5">
            <Palette className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={settings.colorMode}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  colorMode: e.target.value as ViewerSettings['colorMode'],
                })
              }
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="elevation">Elevation (Z)</option>
              <option value="rgb" disabled={!activeDataset.has_colors}>
                RGB Colors {!activeDataset.has_colors ? '(N/A)' : ''}
              </option>
              <option value="intensity" disabled={!activeDataset.has_intensity}>
                Intensity {!activeDataset.has_intensity ? '(N/A)' : ''}
              </option>
            </select>
          </div>

          {/* Point size */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Pt Size:
            </span>
            <input
              type="range"
              min={0.02}
              max={0.4}
              step={0.01}
              value={settings.pointSize}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  pointSize: Number(e.target.value),
                })
              }
              className="w-20 accent-cyan-500"
            />
          </div>

          {/* Background toggles */}
          <div className="flex items-center gap-1">
            {['#070b12', '#111827', '#e2e8f0'].map((bg) => (
              <button
                key={bg}
                type="button"
                onClick={() =>
                  onUpdateSettings({ ...settings, backgroundColor: bg })
                }
                className={`h-5 w-5 rounded border ${
                  settings.backgroundColor === bg
                    ? 'border-cyan-400 ring-1 ring-cyan-400'
                    : 'border-slate-500/40'
                }`}
                style={{ backgroundColor: bg }}
                title={`Background ${bg}`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ ...settings, showGrid: !settings.showGrid })
            }
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs ${
              settings.showGrid
                ? 'bg-cyan-500/20 text-cyan-400'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            <Grid className="h-3.5 w-3.5" />
            Grid
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ ...settings, showAxes: !settings.showAxes })
            }
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs ${
              settings.showAxes
                ? 'bg-cyan-500/20 text-cyan-400'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            <Compass className="h-3.5 w-3.5" />
            Axes
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateSettings({
                ...settings,
                showBoundingBoxes: !settings.showBoundingBoxes,
              })
            }
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs ${
              settings.showBoundingBoxes
                ? 'bg-emerald-500/20 text-emerald-400'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            3D Boxes ({detectedObjects.length})
          </button>
        </div>
      </div>

      {/* Main 3D Viewport */}
      <div className="relative h-[560px] w-full">
        {loading && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center rounded-xl bg-slate-950/75 backdrop-blur-sm">
            <Loader2 className="h-8 w-8 animate-spin text-cyan-400" />
            <p className="mt-2 text-xs font-medium text-slate-200">
              Streaming geometry to WebGL buffer...
            </p>
          </div>
        )}

        {error && !loading && (
          <div className="flex h-full flex-col items-center justify-center rounded-xl border border-rose-500/40 bg-rose-950/20 p-6 text-center">
            <AlertCircle className="h-8 w-8 text-rose-400" />
            <p className="mt-2 text-sm font-semibold text-rose-200">{error}</p>
            <button
              type="button"
              onClick={loadPoints}
              className="mt-3 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-500"
            >
              Retry Load
            </button>
          </div>
        )}

        {!error && (
          <PointCloudCanvas
            preview={preview}
            settings={settings}
            detectedObjects={detectedObjects}
            cameraPreset={cameraPreset}
            cameraTrigger={cameraTrigger}
            onHoverPoint={setHoverCoord}
          />
        )}

        {/* HUD Overlay: Telemetry & Live XYZ Cursor */}
        {preview && (
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
            <div className="rounded-lg border border-slate-700/80 bg-slate-950/85 px-3 py-1.5 font-mono text-[11px] text-slate-200 backdrop-blur">
              Rendered: {preview.sampled_points.toLocaleString()} /{' '}
              {preview.total_points.toLocaleString()} pts · Extent:{' '}
              {preview.bounding_box.size_x.toFixed(1)}m ×{' '}
              {preview.bounding_box.size_y.toFixed(1)}m ×{' '}
              {preview.bounding_box.size_z.toFixed(1)}m
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-950/85 px-3 py-1.5 font-mono text-[11px] text-cyan-300 backdrop-blur">
              <Crosshair className="h-3.5 w-3.5" />
              {hoverCoord
                ? `X: ${hoverCoord[0].toFixed(2)}m  Y: ${hoverCoord[1].toFixed(2)}m  Z: ${hoverCoord[2].toFixed(2)}m`
                : 'Hover cloud for XYZ coordinates · Drag to orbit · Right-drag to pan'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
