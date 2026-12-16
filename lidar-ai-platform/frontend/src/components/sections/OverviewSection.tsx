'use client';

import React from 'react';
import {
  Database,
  Box,
  ScanSearch,
  Mountain,
  Radio,
  Layers,
  Ruler,
  FileText,
  ArrowRight,
  Cpu,
  HardDrive,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  Dataset,
  DeviceCompatibilityReport,
  NavSection,
  ObjectDetectionResult,
  TerrainAnalysisResult,
} from '@/types/lidar';

interface OverviewSectionProps {
  datasets: Dataset[];
  activeDataset: Dataset | null;
  detectionResult: ObjectDetectionResult | null;
  terrainResult: TerrainAnalysisResult | null;
  backendOnline: boolean;
  backendInfo: {
    open3d_available?: boolean;
    torch_available?: boolean;
    laspy_available?: boolean;
  } | null;
  compatibility: DeviceCompatibilityReport | null;
  onNavigate: (section: NavSection) => void;
  onLoadSample: (sampleKey: string) => Promise<void>;
  loadingSample: string | null;
}

export function OverviewSection({
  datasets,
  activeDataset,
  detectionResult,
  terrainResult,
  backendOnline,
  backendInfo,
  compatibility,
  onNavigate,
  onLoadSample,
  loadingSample,
}: OverviewSectionProps) {
  const totalPoints = datasets.reduce((acc, d) => acc + d.point_count, 0);
  const totalBytes = datasets.reduce((acc, d) => acc + d.file_size_bytes, 0);

  const quickActions: Array<{
    title: string;
    desc: string;
    section: NavSection;
    icon: React.ComponentType<{ className?: string }>;
    accent: string;
  }> = [
    {
      title: 'Live LiDAR Scanning',
      desc: 'Connect ARKit/ARCore/External SDK bridges and inspect hardware status.',
      section: 'live-scan',
      icon: Radio,
      accent: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/20',
    },
    {
      title: '3D Point Cloud Viewer',
      desc: 'Interactive Three.js viewport with elevation coloring & camera presets.',
      section: 'viewer',
      icon: Box,
      accent: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/20',
    },
    {
      title: 'AI Object Detection',
      desc: 'Open3D clustering + PointNet neural classification for 3D bounding boxes.',
      section: 'detection',
      icon: ScanSearch,
      accent: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
    },
    {
      title: 'Terrain Analysis',
      desc: 'Generate DEM, DSM, DTM, slope, aspect, hillshade, and contour maps.',
      section: 'terrain',
      icon: Mountain,
      accent: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
    },
    {
      title: '3D Reconstruction',
      desc: 'Poisson & Ball-Pivoting surface mesh generation with ground extraction.',
      section: 'reconstruction',
      icon: Layers,
      accent: 'text-purple-400 bg-purple-500/10 border-purple-500/20',
    },
    {
      title: 'Measurement & Reports',
      desc: 'Measure 3D distance, area, volume and export PDF/CSV/JSON reports.',
      section: 'reports',
      icon: FileText,
      accent: 'text-rose-400 bg-rose-500/10 border-rose-500/20',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-900 via-obsidian-900 to-slate-900 p-6 text-slate-100 shadow-xl dark:border-slate-800">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300">
              <Sparkles className="h-3.5 w-3.5" />
              Production LiDAR & Spatial AI Platform
            </div>
            <h2 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">
              TerraScan AI Engineering Workspace
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm text-slate-300">
              Real-time point cloud ingestion, 3D WebGL inspection, hybrid PointNet + Open3D
              object detection, terrain modeling (DEM/DSM/DTM), and Poisson surface reconstruction.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('datasets')}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
            >
              <Database className="h-4 w-4" />
              Upload Dataset
            </button>
            <button
              type="button"
              disabled={!backendOnline || loadingSample !== null}
              onClick={() => onLoadSample('urban_terrain')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-100 transition hover:bg-slate-700 disabled:opacity-50"
            >
              <Box className="h-4 w-4 text-cyan-400" />
              {loadingSample === 'urban_terrain'
                ? 'Generating Sample...'
                : 'Load Urban LiDAR Sample'}
            </button>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-obsidian-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Stored Datasets
            </span>
            <Database className="h-4 w-4 text-cyan-500" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100">
            {datasets.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {(totalBytes / (1024 * 1024)).toFixed(2)} MB total stored
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-obsidian-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Indexed Points
            </span>
            <Box className="h-4 w-4 text-indigo-500" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100">
            {totalPoints.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Active: {activeDataset ? activeDataset.name : 'None selected'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-obsidian-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              AI & Compute Engine
            </span>
            <Cpu className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="mt-2 text-lg font-bold text-slate-900 dark:text-slate-100">
            {backendOnline ? 'Ready' : 'Offline'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Open3D: {backendInfo?.open3d_available ? 'Yes' : 'No'} · PyTorch:{' '}
            {backendInfo?.torch_available ? 'Yes' : 'No'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-obsidian-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              LiDAR Hardware
            </span>
            {compatibility?.level === 'GREEN' ? (
              <ShieldCheck className="h-4 w-4 text-emerald-500" />
            ) : (
              <ShieldAlert className="h-4 w-4 text-amber-500" />
            )}
          </div>
          <p className="mt-2 text-lg font-bold text-slate-900 dark:text-slate-100">
            {compatibility?.level || 'Checking...'}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
            {compatibility?.lidarHardwareAvailable
              ? 'Hardware sensor detected'
              : 'Upload or external bridge mode'}
          </p>
        </div>
      </div>

      {/* Active Dataset Summary */}
      {activeDataset && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-obsidian-900">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                Active Dataset Telemetry
              </h3>
              <p className="mt-1 text-lg font-bold text-slate-900 dark:text-slate-100">
                {activeDataset.name}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigate('viewer')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700"
              >
                <Box className="h-3.5 w-3.5" />
                Open in 3D Viewer
              </button>
              <button
                type="button"
                onClick={() => onNavigate('measurements')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Ruler className="h-3.5 w-3.5" />
                Measure
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-200 pt-4 text-xs dark:border-slate-800 sm:grid-cols-4">
            <div>
              <p className="text-slate-500 dark:text-slate-400">Format & Points</p>
              <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {activeDataset.file_format.toUpperCase()} ·{' '}
                {activeDataset.point_count.toLocaleString()} pts
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Bounding Extent (m)</p>
              <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {activeDataset.bounding_box
                  ? `${activeDataset.bounding_box.size_x.toFixed(1)} × ${activeDataset.bounding_box.size_y.toFixed(1)} × ${activeDataset.bounding_box.size_z.toFixed(1)}`
                  : 'N/A'}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Detected Objects</p>
              <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {detectionResult ? `${detectionResult.total_objects} clusters` : 'Not run yet'}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Elevation Relief</p>
              <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {terrainResult
                  ? `${terrainResult.elevation_stats.relief_m.toFixed(2)} m`
                  : 'Not run yet'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Workflow Cards */}
      <div>
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Platform Modules
        </h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {quickActions.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.section}
                type="button"
                onClick={() => onNavigate(card.section)}
                className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-left transition hover:border-cyan-500/50 hover:shadow-lg dark:border-slate-800 dark:bg-obsidian-900 dark:hover:border-cyan-500/40"
              >
                <div>
                  <div
                    className={`inline-flex rounded-lg border p-2.5 ${card.accent}`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <h4 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
                    {card.title}
                  </h4>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {card.desc}
                  </p>
                </div>
                <div className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-cyan-600 dark:text-cyan-400">
                  Open module
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Supported Formats Footer Note */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-obsidian-900/60 dark:text-slate-400">
        <div className="flex items-center gap-2">
          <HardDrive className="h-4 w-4 text-cyan-500" />
          <span>
            Supported Formats: <strong>PLY, LAS, LAZ, XYZ, PCD</strong> (plus E57 parser check)
          </span>
        </div>
        <span>SQLite Persistence Active · REST + WebSocket Telemetry</span>
      </div>
    </div>
  );
}
