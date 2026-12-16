'use client';

import React, { useEffect, useState } from 'react';
import {
  ScanSearch,
  Play,
  Loader2,
  Info,
  Box,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import {
  Dataset,
  ObjectDetectionResult,
  PointCloudPreviewData,
  ViewerSettings,
} from '@/types/lidar';
import { api } from '@/lib/api';
import { PointCloudCanvas } from '@/components/viewer/PointCloudCanvas';

interface ObjectDetectionSectionProps {
  activeDataset: Dataset | null;
  detectionResult: ObjectDetectionResult | null;
  onDetectionUpdated: (res: ObjectDetectionResult) => void;
  viewerSettings: ViewerSettings;
  onNotify: (
    type: 'success' | 'error' | 'warning' | 'info',
    title: string,
    message: string
  ) => void;
}

export function ObjectDetectionSection({
  activeDataset,
  detectionResult,
  onDetectionUpdated,
  viewerSettings,
  onNotify,
}: ObjectDetectionSectionProps) {
  const [running, setRunning] = useState(false);
  const [useNeural, setUseNeural] = useState(true);
  const [selectedObjId, setSelectedObjId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [preview, setPreview] = useState<PointCloudPreviewData | null>(null);

  useEffect(() => {
    if (!activeDataset) {
      setPreview(null);
      return;
    }
    api
      .getPointCloudPreview(activeDataset.id, 80000)
      .then(setPreview)
      .catch(() => setPreview(null));
  }, [activeDataset]);

  const handleRun = async () => {
    if (!activeDataset) return;
    setRunning(true);
    try {
      const res = await api.runObjectDetection(activeDataset.id, useNeural);
      onDetectionUpdated(res);
      onNotify(
        'success',
        'Object Detection Complete',
        `Detected ${res.total_objects} 3D object clusters.`
      );
    } catch (err) {
      onNotify(
        'error',
        'Object Detection Failed',
        err instanceof Error ? err.message : 'Pipeline execution failed.'
      );
    } finally {
      setRunning(false);
    }
  };

  if (!activeDataset) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-obsidian-900">
        <ScanSearch className="mx-auto h-10 w-10 text-slate-400" />
        <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
          Select or upload a LiDAR dataset to run 3D Object Detection.
        </p>
      </div>
    );
  }

  const filteredObjects =
    detectionResult?.objects.filter((o) =>
      categoryFilter === 'ALL' ? true : o.category === categoryFilter
    ) ?? [];

  return (
    <div className="space-y-5">
      {/* Control Header */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-obsidian-900 sm:flex-row sm:items-center">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            3D Point-Cloud Object Detection & Classification
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Open3D RANSAC ground removal + DBSCAN 3D clustering + PyTorch PointNet / morphometric classifier.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={useNeural}
              onChange={(e) => setUseNeural(e.target.checked)}
              className="accent-cyan-500"
            />
            Attempt PointNet Weights Fusion
          </label>
          <button
            type="button"
            disabled={running}
            onClick={handleRun}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {running ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            {running ? 'Detecting Objects...' : 'Run Object Detection'}
          </button>
        </div>
      </div>

      {/* Model Disclosure Banner */}
      {detectionResult && (
        <div
          className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs ${
            detectionResult.model_info.weights_loaded
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200'
          }`}
        >
          {detectionResult.model_info.weights_loaded ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          )}
          <div>
            <p className="font-semibold">
              {detectionResult.model_info.weights_loaded
                ? 'Hybrid Neural + Geometric Detections'
                : 'Estimated Classifications (Geometric 3D Clustering Pipeline)'}
            </p>
            <p className="mt-0.5 opacity-90">{detectionResult.model_info.note}</p>
          </div>
        </div>
      )}

      {/* Split Layout: 3D Bounding Box Preview + Detected Object Table */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="h-[460px] xl:col-span-7">
          {preview ? (
            <PointCloudCanvas
              preview={preview}
              settings={{ ...viewerSettings, showBoundingBoxes: true }}
              detectedObjects={filteredObjects}
              selectedObjectId={selectedObjId}
              cameraPreset="iso"
              cameraTrigger={0}
            />
          ) : (
            <div className="flex h-full items-center justify-center rounded-xl border border-slate-200 bg-white text-xs text-slate-500 dark:border-slate-800 dark:bg-obsidian-900">
              <Box className="mr-2 h-4 w-4" /> Loading 3D preview...
            </div>
          )}
        </div>

        <div className="flex h-[460px] flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-obsidian-900 xl:col-span-5">
          <div className="border-b border-slate-200 p-3.5 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Detected Objects ({filteredObjects.length})
              </span>
              {detectionResult && (
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="ALL">All Categories</option>
                  {Object.entries(detectionResult.category_counts).map(
                    ([cat, cnt]) => (
                      <option key={cat} value={cat}>
                        {cat} ({cnt})
                      </option>
                    )
                  )}
                </select>
              )}
            </div>

            {detectionResult && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {Object.entries(detectionResult.category_counts).map(
                  ([cat, count]) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() =>
                        setCategoryFilter((cur) => (cur === cat ? 'ALL' : cat))
                      }
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        categoryFilter === cat
                          ? 'bg-cyan-500 text-slate-950'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {cat}: {count}
                    </button>
                  )
                )}
              </div>
            )}
          </div>

          <div className="flex-1 divide-y divide-slate-200 overflow-y-auto dark:divide-slate-800">
            {!detectionResult ? (
              <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                <Info className="mb-2 h-6 w-6 text-slate-400" />
                Click &ldquo;Run Object Detection&rdquo; to segment and classify 3D objects.
              </div>
            ) : (
              filteredObjects.map((obj) => (
                <button
                  key={obj.id}
                  type="button"
                  onClick={() =>
                    setSelectedObjId((cur) => (cur === obj.id ? null : obj.id))
                  }
                  className={`w-full p-3 text-left transition ${
                    selectedObjId === obj.id
                      ? 'bg-cyan-500/15'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {obj.category}
                      </span>
                      {obj.is_estimated && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-300">
                          Estimated
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-xs font-semibold text-emerald-500">
                      {(obj.confidence * 100).toFixed(0)}% conf
                    </span>
                  </div>
                  <div className="mt-1 grid grid-cols-2 gap-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      XYZ: ({obj.center[0].toFixed(1)}, {obj.center[1].toFixed(1)},{' '}
                      {obj.center[2].toFixed(1)})
                    </span>
                    <span>
                      Size: {obj.dimensions[0].toFixed(1)}×{obj.dimensions[1].toFixed(1)}×
                      {obj.dimensions[2].toFixed(1)}m
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {obj.point_count} pts · {obj.label_note}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
