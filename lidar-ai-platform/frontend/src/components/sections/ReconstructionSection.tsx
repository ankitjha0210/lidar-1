'use client';

import React, { useEffect, useState } from 'react';
import { Layers, Play, Download, Loader2, Eye } from 'lucide-react';
import {
  Dataset,
  PointCloudPreviewData,
  ReconstructionResult,
  ViewerSettings,
} from '@/types/lidar';
import { getApiBaseUrl, api } from '@/lib/api';
import { PointCloudCanvas } from '@/components/viewer/PointCloudCanvas';

interface ReconstructionSectionProps {
  activeDataset: Dataset | null;
  viewerSettings: ViewerSettings;
  onNotify: (
    type: 'success' | 'error' | 'warning' | 'info',
    title: string,
    message: string
  ) => void;
}

export function ReconstructionSection({
  activeDataset,
  viewerSettings,
  onNotify,
}: ReconstructionSectionProps) {
  const [method, setMethod] = useState<'poisson' | 'ball_pivoting' | 'alpha_shape'>(
    'poisson'
  );
  const [depth, setDepth] = useState<number>(7);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ReconstructionResult | null>(null);
  const [preview, setPreview] = useState<PointCloudPreviewData | null>(null);
  const [showMesh, setShowMesh] = useState(true);

  useEffect(() => {
    if (!activeDataset) {
      setResult(null);
      setPreview(null);
      return;
    }
    api
      .getPointCloudPreview(activeDataset.id, 60000)
      .then(setPreview)
      .catch(() => setPreview(null));
    api
      .getLatestReconstruction(activeDataset.id)
      .then(setResult)
      .catch(() => setResult(null));
  }, [activeDataset]);

  const handleReconstruct = async () => {
    if (!activeDataset) return;
    setRunning(true);
    try {
      const res = await api.runReconstruction(activeDataset.id, method, depth);
      setResult(res);
      setShowMesh(true);
      onNotify(
        'success',
        '3D Reconstruction Complete',
        `Generated ${res.triangle_count.toLocaleString()} triangles via ${res.method}.`
      );
    } catch (err) {
      onNotify(
        'error',
        'Reconstruction Failed',
        err instanceof Error ? err.message : 'Unable to reconstruct mesh.'
      );
    } finally {
      setRunning(false);
    }
  };

  if (!activeDataset) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-obsidian-900">
        <Layers className="mx-auto h-10 w-10 text-slate-400" />
        <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
          Select or upload a LiDAR dataset to run 3D Surface Reconstruction.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-obsidian-900 sm:flex-row sm:items-center">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Open3D Surface Mesh & Environment Reconstruction
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Normal estimation, RANSAC ground extraction, building footprint isolation, and 3D mesh generation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={method}
            onChange={(e) =>
              setMethod(
                e.target.value as 'poisson' | 'ball_pivoting' | 'alpha_shape'
              )
            }
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="poisson">Screened Poisson</option>
            <option value="ball_pivoting">Ball Pivoting (BPA)</option>
            <option value="alpha_shape">Alpha Shape</option>
          </select>

          {method === 'poisson' && (
            <select
              value={depth}
              onChange={(e) => setDepth(Number(e.target.value))}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value={6}>Octree Depth 6 (Fast)</option>
              <option value={7}>Octree Depth 7 (Balanced)</option>
              <option value={8}>Octree Depth 8 (High Detail)</option>
            </select>
          )}

          <button
            type="button"
            disabled={running}
            onClick={handleReconstruct}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {running ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            {running ? 'Reconstructing...' : 'Build 3D Mesh'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="relative h-[480px] xl:col-span-8">
          <PointCloudCanvas
            preview={preview}
            settings={viewerSettings}
            cameraPreset="iso"
            cameraTrigger={0}
            reconstructionMesh={
              result
                ? {
                    vertices: result.preview_vertices,
                    indices: result.preview_indices,
                    normals: result.preview_normals,
                  }
                : null
            }
            showMeshOverlay={showMesh}
          />
          {result && (
            <button
              type="button"
              onClick={() => setShowMesh((s) => !s)}
              className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-1.5 text-xs font-medium text-slate-100 backdrop-blur"
            >
              <Eye className="h-3.5 w-3.5 text-cyan-400" />
              {showMesh ? 'Hide Surface Mesh' : 'Show Surface Mesh'}
            </button>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-obsidian-900 xl:col-span-4">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Reconstruction Metrics
          </h4>

          {!result ? (
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
              Run 3D reconstruction to compute triangle topology, ground extraction counts, and exportable PLY meshes.
            </p>
          ) : (
            <div className="mt-4 space-y-3 text-xs">
              <div className="flex justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Algorithm</span>
                <span className="font-semibold uppercase text-slate-900 dark:text-slate-100">
                  {result.method}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Vertices</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {result.vertex_count.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Triangles</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {result.triangle_count.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Surface Area</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {result.surface_area_m2.toLocaleString()} m²
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">
                  Volume {result.is_watertight ? '(Watertight)' : '(Convex Hull Est.)'}
                </span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {result.volume_estimate_m3 !== null
                    ? `${result.volume_estimate_m3.toLocaleString()} m³`
                    : 'N/A'}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Extracted Ground Points</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {result.ground_point_count.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between pb-2">
                <span className="text-slate-500 dark:text-slate-400">Building Footprints</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {result.building_footprint_count}
                </span>
              </div>

              <a
                href={`${getApiBaseUrl()}${result.mesh_url}`}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
              >
                <Download className="h-4 w-4" />
                Download Reconstructed Mesh (.PLY)
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
