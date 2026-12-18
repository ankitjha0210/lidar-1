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
  Search,
  Sparkles,
  Download,
  Cpu,
  Image as ImageIcon,
  Network,
  Tag,
  HelpCircle,
} from 'lucide-react';
import {
  Dataset,
  DetectedObject,
  ModelRegistryStatus,
  NaturalLanguageQueryResult,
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

const SAMPLE_PROMPTS = [
  'Find all trees',
  'Detect vehicles near buildings',
  'Find rocks larger than 1 meter',
  'Identify obstacles on the road',
  'Show all objects above ground level',
  'Find unknown objects',
];

const MANUAL_CATEGORY_PRESETS = [
  'Car',
  'Truck',
  'Excavator',
  'Crane',
  'Building',
  'Electric Pole',
  'Fallen Tree',
  'Large Rock',
  'Road Debris',
  'Dog',
  'Cattle',
  'Construction Barrier',
  'Container',
];

export function ObjectDetectionSection({
  activeDataset,
  detectionResult,
  onDetectionUpdated,
  viewerSettings,
  onNotify,
}: ObjectDetectionSectionProps) {
  const [activeTab, setActiveTab] = useState<'3d' | '2d' | 'models'>('3d');
  const [running, setRunning] = useState(false);
  const [useNeural, setUseNeural] = useState(true);
  const [selectedObjId, setSelectedObjId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [minConfidence, setMinConfidence] = useState<number>(0.0);
  const [preview, setPreview] = useState<PointCloudPreviewData | null>(null);

  // Natural Language / Open-Vocabulary Search
  const [nlQuery, setNlQuery] = useState('');
  const [nlResult, setNlResult] = useState<NaturalLanguageQueryResult | null>(null);

  // Unknown Object Manual Classification
  const [customClassInput, setCustomClassInput] = useState('');
  const [savingClass, setSavingClass] = useState(false);

  // 2D Segmentation state
  const [segPrompts, setSegPrompts] = useState(
    'red vehicle, tree, building, electric pole, obstacle'
  );
  const [segLoading, setSegLoading] = useState(false);
  const [segResult, setSegResult] = useState<{
    modality: string;
    model_used: string;
    detections: Array<{
      label: string;
      confidence: number;
      modality: string;
      bbox_px: [number, number, number, number];
    }>;
    overlay_png_base64: string | null;
    note: string;
  } | null>(null);

  // Model Manager state
  const [modelStatus, setModelStatus] = useState<ModelRegistryStatus | null>(null);

  useEffect(() => {
    setNlResult(null);
    setSelectedObjId(null);
    if (!activeDataset) {
      setPreview(null);
      return;
    }
    api
      .getPointCloudPreview(activeDataset.id, 80000)
      .then(setPreview)
      .catch(() => setPreview(null));
  }, [activeDataset]);

  useEffect(() => {
    if (activeTab === 'models' && !modelStatus) {
      api.getModelsStatus().then(setModelStatus).catch(() => null);
    }
  }, [activeTab, modelStatus]);

  const handleRun = async () => {
    if (!activeDataset) return;
    setRunning(true);
    setNlResult(null);
    try {
      const res = await api.runObjectDetection(activeDataset.id, useNeural);
      onDetectionUpdated(res);
      onNotify(
        'success',
        '3D Detection & Scene Analysis Complete',
        `Identified ${res.total_objects} 3D object clusters and ${res.scene_understanding?.total_insights ?? 0} scene relationships.`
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

  const handleNlSearch = async (queryOverride?: string) => {
    const q = (queryOverride ?? nlQuery).trim();
    if (!q || !activeDataset || !detectionResult) return;
    if (queryOverride) setNlQuery(queryOverride);
    try {
      const res = await api.queryDetectedObjects(
        activeDataset.id,
        q,
        detectionResult.objects,
        activeDataset.has_colors
      );
      setNlResult(res);
      if (res.warnings.length > 0 && res.matched_count === 0) {
        onNotify('warning', 'Open-Vocabulary Search', res.warnings[0]);
      }
    } catch (err) {
      onNotify(
        'error',
        'Query Failed',
        err instanceof Error ? err.message : 'Unable to execute natural language query.'
      );
    }
  };

  const handleManualClassify = async (obj: DetectedObject) => {
    if (!activeDataset || !detectionResult || !customClassInput.trim()) return;
    setSavingClass(true);
    const label = customClassInput.trim();
    try {
      await api.classifyUnknownObject(activeDataset.id, obj.id, label);
      const updated = await api.getLatestObjectDetection(activeDataset.id);
      if (updated) onDetectionUpdated(updated);
      setCustomClassInput('');
      onNotify('success', 'Object Classified', `Saved label "${label}" for cluster.`);
    } catch (err) {
      onNotify(
        'error',
        'Classification Failed',
        err instanceof Error ? err.message : 'Could not save classification.'
      );
    } finally {
      setSavingClass(false);
    }
  };

  const handleExportDetections = (fmt: 'json' | 'csv') => {
    if (!detectionResult) return;
    let content = '';
    let mime = 'application/json';
    if (fmt === 'json') {
      content = JSON.stringify(detectionResult, null, 2);
    } else {
      mime = 'text/csv';
      const rows = [
        'ID,Category,Status,Confidence,X,Y,Z,Width,Depth,Height,Points,Note',
        ...detectionResult.objects.map((o) =>
          `"${o.id}","${o.category}","${o.status_tier || 'probable'}",${o.confidence},${o.center[0]},${o.center[1]},${o.center[2]},${o.dimensions[0]},${o.dimensions[1]},${o.dimensions[2]},${o.point_count},"${o.label_note.replace(/"/g, '""')}"`
        ),
      ];
      content = rows.join('\n');
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDataset?.name.replace(/\s+/g, '_') || 'detections'}_objects.${fmt}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handle2dImageUpload = async (file: File) => {
    setSegLoading(true);
    try {
      const res = await api.segment2dImage(file, segPrompts, 0.15);
      setSegResult(res);
      onNotify('success', '2D Segmentation Complete', `Processed with ${res.model_used}`);
    } catch (err) {
      onNotify(
        'warning',
        '2D Vision Backend Required',
        err instanceof Error ? err.message : 'Connect Python backend for 2D SAM 2 / OWL-ViT.'
      );
    } finally {
      setSegLoading(false);
    }
  };

  const filteredObjects = (detectionResult?.objects ?? []).filter((o) => {
    if (o.confidence < minConfidence) return false;
    if (categoryFilter !== 'ALL' && o.category !== categoryFilter) return false;
    if (statusFilter !== 'ALL' && (o.status_tier || 'probable') !== statusFilter) return false;
    if (nlResult && !nlResult.matched_ids.includes(o.id)) return false;
    return true;
  });

  const selectedObject =
    filteredObjects.find((o) => o.id === selectedObjId) ||
    detectionResult?.objects.find((o) => o.id === selectedObjId) ||
    null;

  return (
    <div className="space-y-5">
      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-obsidian-900">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('3d')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
              activeTab === '3d'
                ? 'bg-cyan-500 text-slate-950'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <ScanSearch className="h-3.5 w-3.5" />
            3D LiDAR Detection & Scene AI
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('2d')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
              activeTab === '2d'
                ? 'bg-cyan-500 text-slate-950'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            2D Open-Vocab & SAM 2 Segmentation
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('models')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
              activeTab === 'models'
                ? 'bg-cyan-500 text-slate-950'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            AI Model Manager
          </button>
        </div>

        {detectionResult && activeTab === '3d' && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => handleExportDetections('csv')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => handleExportDetections('json')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              JSON
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: 3D LiDAR Detection + Natural Language Search + Scene Understanding */}
      {activeTab === '3d' && (
        <>
          {!activeDataset ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-obsidian-900">
              <ScanSearch className="mx-auto h-10 w-10 text-slate-400" />
              <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                Select or upload a LiDAR dataset to run 3D Object Detection & Scene Understanding.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Run + Natural Language Query Bar */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-obsidian-900">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Open-Vocabulary 3D Object Detection & Unknown Discovery
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Separates Confirmed, Probable, Uncertain, and Unknown anomalies; supports custom natural-language spatial queries.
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
                      PointNet Fusion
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
                      {running ? 'Analyzing 3D Scene...' : 'Run Object Detection'}
                    </button>
                  </div>
                </div>

                {/* Natural Language Search */}
                <div className="mt-4 border-t border-slate-200 pt-4 dark:border-slate-800">
                  <div className="flex flex-wrap gap-2">
                    <div className="relative min-w-[240px] flex-1">
                      <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="text"
                        value={nlQuery}
                        onChange={(e) => setNlQuery(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleNlSearch()}
                        placeholder='Ask AI: e.g. "Detect vehicles near buildings" or "Find rocks larger than 1 meter"'
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!detectionResult || !nlQuery.trim()}
                      onClick={() => handleNlSearch()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-40"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Search 3D Scene
                    </button>
                    {nlResult && (
                      <button
                        type="button"
                        onClick={() => {
                          setNlResult(null);
                          setNlQuery('');
                        }}
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                      >
                        Clear Filter ({nlResult.matched_count})
                      </button>
                    )}
                  </div>

                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {SAMPLE_PROMPTS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        disabled={!detectionResult}
                        onClick={() => handleNlSearch(p)}
                        className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 hover:border-cyan-500/50 hover:text-cyan-500 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300"
                      >
                        {p}
                      </button>
                    ))}
                  </div>

                  {nlResult?.warnings && nlResult.warnings.length > 0 && (
                    <div className="mt-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                      {nlResult.warnings.join(' ')}
                    </div>
                  )}
                </div>
              </div>

              {/* Confidence & Honesty Disclosure */}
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
                        ? 'Hybrid Neural + Geometric 3D Detections'
                        : '3D Geometric Clustering & Morphometric Estimation'}
                    </p>
                    <p className="mt-0.5 opacity-90">{detectionResult.model_info.note}</p>
                  </div>
                </div>
              )}

              {/* 3D Viewport + Object List & Inspector */}
              <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                <div className="space-y-4 xl:col-span-7">
                  <div className="h-[460px]">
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

                  {/* Scene Understanding Panel */}
                  {detectionResult?.scene_understanding &&
                    detectionResult.scene_understanding.insights.length > 0 && (
                      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-obsidian-900">
                        <div className="flex items-center gap-2">
                          <Network className="h-4 w-4 text-cyan-500" />
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                            3D Scene Understanding & Spatial Relationships
                          </h4>
                        </div>
                        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          {detectionResult.scene_understanding.insights.map((ins, i) => (
                            <div
                              key={i}
                              className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/50"
                            >
                              <p className="font-semibold text-cyan-600 dark:text-cyan-400">
                                {ins.title}
                              </p>
                              <p className="mt-1 text-slate-600 dark:text-slate-300">
                                {ins.description}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                </div>

                {/* Right Column: Filters + Object List + Selected Inspector */}
                <div className="flex flex-col gap-4 xl:col-span-5">
                  <div className="flex h-[460px] flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-obsidian-900">
                    <div className="space-y-2.5 border-b border-slate-200 p-3.5 dark:border-slate-800">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Objects ({filteredObjects.length})
                        </span>
                        <div className="flex gap-1.5">
                          <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                          >
                            <option value="ALL">All Status</option>
                            <option value="confirmed">Confirmed</option>
                            <option value="probable">Probable</option>
                            <option value="uncertain">Uncertain</option>
                            <option value="unknown">Unknown</option>
                          </select>
                          {detectionResult && (
                            <select
                              value={categoryFilter}
                              onChange={(e) => setCategoryFilter(e.target.value)}
                              className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-800"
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
                      </div>

                      <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>Min Conf: {(minConfidence * 100).toFixed(0)}%</span>
                        <input
                          type="range"
                          min={0}
                          max={0.95}
                          step={0.05}
                          value={minConfidence}
                          onChange={(e) => setMinConfidence(Number(e.target.value))}
                          className="flex-1 accent-cyan-500"
                        />
                      </div>
                    </div>

                    <div className="flex-1 divide-y divide-slate-200 overflow-y-auto dark:divide-slate-800">
                      {!detectionResult ? (
                        <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                          <Info className="mb-2 h-6 w-6 text-slate-400" />
                          Click &ldquo;Run Object Detection&rdquo; to analyze 3D objects and relationships.
                        </div>
                      ) : filteredObjects.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                          No objects match the current filters or confidence threshold.
                        </div>
                      ) : (
                        filteredObjects.map((obj) => {
                          const tier = obj.status_tier || 'probable';
                          const tierBadge: Record<string, string> = {
                            confirmed: 'bg-emerald-500/20 text-emerald-400',
                            probable: 'bg-cyan-500/20 text-cyan-400',
                            uncertain: 'bg-amber-500/20 text-amber-400',
                            unknown: 'bg-rose-500/20 text-rose-400',
                          };
                          return (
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
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {tier === 'unknown' && (
                                    <HelpCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                                  )}
                                  <span className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                                    {obj.category}
                                  </span>
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                      tierBadge[tier] || tierBadge.probable
                                    }`}
                                  >
                                    {tier}
                                  </span>
                                </div>
                                <span className="font-mono text-xs font-semibold text-emerald-500">
                                  {(obj.confidence * 100).toFixed(0)}%
                                </span>
                              </div>
                              <div className="mt-1 grid grid-cols-2 gap-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                <span>
                                  XYZ: ({obj.center[0].toFixed(1)}, {obj.center[1].toFixed(1)},{' '}
                                  {obj.center[2].toFixed(1)})
                                </span>
                                <span>
                                  {obj.dimensions[0].toFixed(1)}×{obj.dimensions[1].toFixed(1)}×
                                  {obj.dimensions[2].toFixed(1)}m
                                </span>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Selected Object Inspector & Unknown Object Manual Classification */}
                  {selectedObject && (
                    <div className="rounded-xl border border-cyan-500/30 bg-white p-4 text-xs dark:bg-obsidian-900">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          Selected: {selectedObject.category}
                        </span>
                        <span className="font-mono text-slate-500">
                          {selectedObject.point_count} pts
                        </span>
                      </div>
                      <p className="mt-1 text-slate-500 dark:text-slate-400">
                        {selectedObject.label_note}
                      </p>

                      <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                        <label className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                          <Tag className="h-3.5 w-3.5 text-cyan-500" />
                          Reclassify / Label Object (Persists to Database)
                        </label>
                        <div className="mt-2 flex gap-2">
                          <input
                            type="text"
                            list="manual-category-presets"
                            value={customClassInput}
                            onChange={(e) => setCustomClassInput(e.target.value)}
                            placeholder="Enter custom category (e.g. Excavator, Fallen Tree, Dog)"
                            className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                          />
                          <datalist id="manual-category-presets">
                            {MANUAL_CATEGORY_PRESETS.map((p) => (
                              <option key={p} value={p} />
                            ))}
                          </datalist>
                          <button
                            type="button"
                            disabled={savingClass || !customClassInput.trim()}
                            onClick={() => handleManualClassify(selectedObject)}
                            className="rounded-lg bg-cyan-600 px-3 py-1.5 font-semibold text-white hover:bg-cyan-500 disabled:opacity-40"
                          >
                            {savingClass ? 'Saving...' : 'Save Label'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* TAB 2: 2D Open-Vocabulary Detection & SAM 2 Segmentation */}
      {activeTab === '2d' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-obsidian-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            2D Open-Vocabulary Object Detection & Image Segmentation (SAM 2 / OWL-ViT)
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Upload a 2D image to run open-vocabulary prompt detection and pixel segmentation. Clearly separated from 3D LiDAR point-cloud coordinates.
          </p>

          <div className="mt-4 flex flex-wrap gap-3">
            <input
              type="text"
              value={segPrompts}
              onChange={(e) => setSegPrompts(e.target.value)}
              placeholder="Comma-separated prompts (e.g. red car, excavator, dog, fallen tree)"
              className="min-w-[260px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500">
              {segLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ImageIcon className="h-4 w-4" />
              )}
              {segLoading ? 'Segmenting...' : 'Upload Image & Segment'}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handle2dImageUpload(f);
                }}
              />
            </label>
          </div>

          {segResult && (
            <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
              {segResult.overlay_png_base64 && (
                <div className="overflow-hidden rounded-lg border border-slate-700 bg-slate-950">
                  <img
                    src={`data:image/png;base64,${segResult.overlay_png_base64}`}
                    alt="2D Segmentation Overlay"
                    className="h-auto w-full"
                  />
                </div>
              )}
              <div className="space-y-2 text-xs">
                <p className="font-semibold text-cyan-400">{segResult.model_used}</p>
                <p className="text-slate-400">{segResult.note}</p>
                <div className="max-h-64 divide-y divide-slate-800 overflow-y-auto rounded-lg border border-slate-800">
                  {segResult.detections.map((d, i) => (
                    <div key={i} className="flex justify-between p-2.5">
                      <span>{d.label}</span>
                      <span className="font-mono text-emerald-400">
                        {(d.confidence * 100).toFixed(0)}% · [{d.bbox_px.join(', ')}]
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: AI Model Manager */}
      {activeTab === 'models' && (
        <div className="space-y-4">
          {modelStatus ? (
            <>
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-obsidian-900 sm:grid-cols-4">
                <div>
                  <p className="text-slate-500">Compute Device</p>
                  <p className="mt-0.5 font-semibold">{modelStatus.hardware.device}</p>
                </div>
                <div>
                  <p className="text-slate-500">GPU / VRAM</p>
                  <p className="mt-0.5 font-semibold">
                    {modelStatus.hardware.gpu_name
                      ? `${modelStatus.hardware.gpu_name} (${modelStatus.hardware.vram_gb} GB)`
                      : 'CPU Mode'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">6 GB VRAM Mode</p>
                  <p className="mt-0.5 font-semibold">
                    {modelStatus.hardware.low_vram_6gb_optimization ? 'FP16 Optimized' : modelStatus.hardware.recommended_dtype}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Free Disk Space</p>
                  <p className="mt-0.5 font-semibold">{modelStatus.hardware.free_disk_gb} GB</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {modelStatus.models.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-obsidian-900"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {m.name}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          m.status === 'ready'
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : 'bg-amber-500/20 text-amber-400'
                        }`}
                      >
                        {m.status}
                      </span>
                    </div>
                    <p className="mt-1 text-cyan-500">{m.modality}</p>
                    <p className="mt-1.5 text-slate-500 dark:text-slate-400">{m.notes}</p>
                    <p className="mt-2 font-mono text-[11px] text-slate-400">
                      VRAM: {m.vram_required_gb} GB · Disk: {m.disk_required_gb} GB · {m.install_hint}
                    </p>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-obsidian-900">
              Loading AI model registry...
            </div>
          )}
        </div>
      )}
    </div>
  );
}
