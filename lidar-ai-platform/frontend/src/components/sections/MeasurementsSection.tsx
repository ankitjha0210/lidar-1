'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Ruler, Trash2, Plus, RotateCcw, Crosshair } from 'lucide-react';
import {
  Dataset,
  MeasurementRecord,
  PointCloudPreviewData,
  ViewerSettings,
} from '@/types/lidar';
import { api } from '@/lib/api';
import { PointCloudCanvas } from '@/components/viewer/PointCloudCanvas';

interface MeasurementsSectionProps {
  activeDataset: Dataset | null;
  viewerSettings: ViewerSettings;
  onNotify: (
    type: 'success' | 'error' | 'warning' | 'info',
    title: string,
    message: string
  ) => void;
}

export function MeasurementsSection({
  activeDataset,
  viewerSettings,
  onNotify,
}: MeasurementsSectionProps) {
  const [preview, setPreview] = useState<PointCloudPreviewData | null>(null);
  const [measurements, setMeasurements] = useState<MeasurementRecord[]>([]);
  const [toolType, setToolType] =
    useState<MeasurementRecord['measurement_type']>('distance');
  const [label, setLabel] = useState('');
  const [pickedPoints, setPickedPoints] = useState<Array<[number, number, number]>>(
    []
  );
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!activeDataset) {
      setPreview(null);
      setMeasurements([]);
      return;
    }
    try {
      const [pts, list] = await Promise.all([
        api.getPointCloudPreview(activeDataset.id, 80000),
        api.listMeasurements(activeDataset.id),
      ]);
      setPreview(pts);
      setMeasurements(list);
    } catch {
      // handled gracefully
    }
  }, [activeDataset]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSave = async () => {
    if (!activeDataset) return;
    const minNeeded =
      toolType === 'coordinate'
        ? 1
        : toolType === 'distance' || toolType === 'height'
        ? 2
        : 3;

    if (pickedPoints.length < minNeeded) {
      onNotify(
        'warning',
        'Insufficient Points',
        `Click at least ${minNeeded} point(s) on the 3D point cloud for ${toolType}.`
      );
      return;
    }

    setSaving(true);
    try {
      const created = await api.createMeasurement(activeDataset.id, {
        measurement_type: toolType,
        label: label.trim() || `${toolType.toUpperCase()} Measurement`,
        points: pickedPoints,
        notes: 'Picked interactively in 3D LiDAR workspace',
      });
      setMeasurements((prev) => [created, ...prev]);
      setPickedPoints([]);
      setLabel('');
      onNotify(
        'success',
        'Measurement Saved',
        `${created.label}: ${created.value} ${created.unit}`
      );
    } catch (err) {
      onNotify(
        'error',
        'Measurement Error',
        err instanceof Error ? err.message : 'Unable to save measurement.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteMeasurement(id);
      setMeasurements((prev) => prev.filter((m) => m.id !== id));
    } catch (err) {
      onNotify(
        'error',
        'Delete Failed',
        err instanceof Error ? err.message : 'Could not delete measurement.'
      );
    }
  };

  if (!activeDataset) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-obsidian-900">
        <Ruler className="mx-auto h-10 w-10 text-slate-400" />
        <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
          Select or upload a LiDAR dataset to use 3D Measurement Tools.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
      {/* Interactive 3D Canvas */}
      <div className="space-y-3 xl:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-obsidian-900">
          <div className="flex items-center gap-2 text-xs text-cyan-500">
            <Crosshair className="h-4 w-4" />
            <span className="font-medium">
              Click directly on points in the 3D cloud to place measurement vertices ({pickedPoints.length} selected)
            </span>
          </div>
          <button
            type="button"
            onClick={() => setPickedPoints([])}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Clear Picks
          </button>
        </div>

        <div className="h-[500px]">
          <PointCloudCanvas
            preview={preview}
            settings={viewerSettings}
            cameraPreset="iso"
            cameraTrigger={0}
            pickedPoints={pickedPoints}
            measurementMode={true}
            onPickPoint={(pt) => setPickedPoints((prev) => [...prev, pt])}
          />
        </div>
      </div>

      {/* Controls & Saved Measurements */}
      <div className="space-y-4 xl:col-span-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-obsidian-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            New Spatial Measurement
          </h3>

          <div className="mt-3 space-y-3 text-xs">
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-300">
                Measurement Mode
              </label>
              <select
                value={toolType}
                onChange={(e) =>
                  setToolType(
                    e.target.value as MeasurementRecord['measurement_type']
                  )
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="distance">3D Distance (2+ pts, meters)</option>
                <option value="height">Vertical Height ΔZ (2 pts, meters)</option>
                <option value="area">Planar Area Estimation (3+ pts, m²)</option>
                <option value="volume">Prism Volume Estimation (3+ pts, m³)</option>
                <option value="coordinate">Point Coordinate Inspection (1 pt)</option>
                <option value="bbox">Bounding Box Volume Estimation (3+ pts, m³)</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-300">
                Label
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g., Building Facade Height"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            {pickedPoints.length > 0 && (
              <div className="max-h-28 overflow-y-auto rounded-lg bg-slate-50 p-2 font-mono text-[11px] dark:bg-slate-800/70">
                {pickedPoints.map((p, i) => (
                  <div key={i}>
                    P{i + 1}: ({p[0].toFixed(2)}, {p[1].toFixed(2)}, {p[2].toFixed(2)}) m
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={saving || pickedPoints.length === 0}
              onClick={handleSave}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {saving ? 'Computing...' : 'Compute & Save Measurement'}
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-obsidian-900">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Saved Measurements ({measurements.length})
          </h4>
          <div className="mt-3 max-h-[260px] divide-y divide-slate-200 overflow-y-auto dark:divide-slate-800">
            {measurements.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                No measurements recorded for this dataset yet.
              </p>
            ) : (
              measurements.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between py-2.5 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {m.label}
                      </span>
                      {m.is_estimated && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-300">
                          Estimated
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-mono text-cyan-600 dark:text-cyan-400">
                      {m.value} {m.unit} · ({m.measurement_type})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(m.id)}
                    className="rounded p-1.5 text-rose-500 hover:bg-rose-500/10"
                    title="Delete measurement"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
