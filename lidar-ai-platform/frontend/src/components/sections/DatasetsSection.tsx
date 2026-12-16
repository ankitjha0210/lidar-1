'use client';

import React, { useRef, useState } from 'react';
import {
  Upload,
  FileCheck,
  Trash2,
  Download,
  Pencil,
  Check,
  X,
  Box,
  Database,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { Dataset } from '@/types/lidar';
import { api } from '@/lib/api';

interface DatasetsSectionProps {
  datasets: Dataset[];
  activeDatasetId: string | null;
  onSelectAndOpen: (datasetId: string) => void;
  onRefresh: () => Promise<void>;
  onLoadSample: (sampleKey: string) => Promise<void>;
  loadingSample: string | null;
  onNotify: (
    type: 'success' | 'error' | 'warning' | 'info',
    title: string,
    message: string
  ) => void;
}

const ALLOWED_EXTENSIONS = ['.ply', '.las', '.laz', '.xyz', '.pcd', '.e57'];

export function DatasetsSection({
  datasets,
  activeDatasetId,
  onSelectAndOpen,
  onRefresh,
  onLoadSample,
  loadingSample,
  onNotify,
}: DatasetsSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [customName, setCustomName] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const validateAndUpload = async (file: File) => {
    const ext = '.' + (file.name.split('.').pop()?.toLowerCase() || '');
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      onNotify(
        'error',
        'Unsupported File Format',
        `File "${file.name}" has extension "${ext}". Supported formats: ${ALLOWED_EXTENSIONS.join(', ')}.`
      );
      return;
    }

    if (file.size === 0) {
      onNotify('error', 'Empty File', 'Cannot upload an empty file.');
      return;
    }

    setUploading(true);
    try {
      const created = await api.uploadDataset(
        file,
        customName.trim() || undefined
      );
      setCustomName('');
      await onRefresh();
      onNotify(
        'success',
        'Dataset Indexed',
        `Uploaded "${created.name}" (${created.point_count.toLocaleString()} points).`
      );
      onSelectAndOpen(created.id);
    } catch (err) {
      onNotify(
        'error',
        'Upload Failed',
        err instanceof Error ? err.message : 'Unable to process uploaded file.'
      );
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRename = async (id: string) => {
    if (!editingName.trim()) return;
    try {
      await api.renameDataset(id, editingName.trim());
      setEditingId(null);
      await onRefresh();
      onNotify('success', 'Dataset Renamed', 'Metadata updated in SQLite.');
    } catch (err) {
      onNotify(
        'error',
        'Rename Failed',
        err instanceof Error ? err.message : 'Could not rename dataset.'
      );
    }
  };

  const handleDelete = async (ds: Dataset) => {
    setDeletingId(ds.id);
    try {
      await api.deleteDataset(ds.id);
      await onRefresh();
      onNotify('info', 'Dataset Deleted', `Removed "${ds.name}".`);
    } catch (err) {
      onNotify(
        'error',
        'Delete Failed',
        err instanceof Error ? err.message : 'Could not delete dataset.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Upload Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-obsidian-900">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Upload LiDAR Point Cloud Dataset
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Supported formats: <strong>PLY, LAS, LAZ, XYZ, PCD</strong> (plus E57 validation). Extracted point counts and bounding boxes persist in SQLite.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={loadingSample !== null}
              onClick={() => onLoadSample('urban_terrain')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-600 hover:bg-cyan-500/20 disabled:opacity-50 dark:text-cyan-300"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {loadingSample === 'urban_terrain'
                ? 'Generating...'
                : 'Sample: Urban Corridor'}
            </button>
            <button
              type="button"
              disabled={loadingSample !== null}
              onClick={() => onLoadSample('forest_canopy')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-600 hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {loadingSample === 'forest_canopy'
                ? 'Generating...'
                : 'Sample: Forest Canopy'}
            </button>
          </div>
        </div>

        <div className="mt-4">
          <input
            type="text"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder="Optional custom dataset label (defaults to filename)"
            className="mb-3 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100"
          />

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const file = e.dataTransfer.files?.[0];
              if (file) validateAndUpload(file);
            }}
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition ${
              dragActive
                ? 'border-cyan-400 bg-cyan-500/10'
                : 'border-slate-300 bg-slate-50/50 dark:border-slate-700 dark:bg-slate-800/30'
            }`}
          >
            {uploading ? (
              <>
                <Loader2 className="h-8 w-8 animate-spin text-cyan-500" />
                <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-200">
                  Validating & indexing point cloud...
                </p>
              </>
            ) : (
              <>
                <Upload className="h-8 w-8 text-cyan-500" />
                <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-200">
                  Drag and drop your LiDAR file here, or browse from disk
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Max upload size: 500 MB · Automatic bounding box & attribute extraction
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".ply,.las,.laz,.xyz,.pcd,.e57"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) validateAndUpload(file);
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
                >
                  Select Point Cloud File
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Stored Datasets Table */}
      <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-obsidian-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-cyan-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Stored Datasets ({datasets.length})
            </h3>
          </div>
        </div>

        {datasets.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No datasets stored yet. Upload a point cloud file or generate a sample survey above.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {datasets.map((ds) => {
              const isActive = ds.id === activeDatasetId;
              const isEditing = editingId === ds.id;
              return (
                <div
                  key={ds.id}
                  className={`flex flex-col justify-between gap-4 p-4 transition sm:flex-row sm:items-center ${
                    isActive ? 'bg-cyan-500/5' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <FileCheck className="h-4 w-4 shrink-0 text-emerald-500" />
                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            className="rounded border border-cyan-500 bg-slate-900 px-2 py-0.5 text-xs text-slate-100 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleRename(ds.id)}
                            className="rounded bg-emerald-600 p-1 text-white"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded bg-slate-700 p-1 text-white"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {ds.name}
                        </p>
                      )}
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {ds.file_format}
                      </span>
                      {isActive && (
                        <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-600 dark:text-cyan-300">
                          ACTIVE
                        </span>
                      )}
                    </div>

                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>{ds.point_count.toLocaleString()} points</span>
                      <span>{(ds.file_size_bytes / 1024).toFixed(1)} KB</span>
                      {ds.bounding_box && (
                        <span>
                          Extent: {ds.bounding_box.size_x.toFixed(1)}m ×{' '}
                          {ds.bounding_box.size_y.toFixed(1)}m ×{' '}
                          {ds.bounding_box.size_z.toFixed(1)}m
                        </span>
                      )}
                      <span>
                        Attributes:{' '}
                        {[
                          ds.has_colors && 'RGB',
                          ds.has_intensity && 'Intensity',
                          ds.has_normals && 'Normals',
                          ds.has_classification && 'Class',
                        ]
                          .filter(Boolean)
                          .join(', ') || 'XYZ only'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectAndOpen(ds.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
                    >
                      <Box className="h-3.5 w-3.5" />
                      Open in 3D
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(ds.id);
                        setEditingName(ds.name);
                      }}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      title="Rename dataset"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>

                    <a
                      href={api.getDownloadUrl(ds.id)}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      title="Download original file"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </a>

                    <button
                      type="button"
                      disabled={deletingId === ds.id}
                      onClick={() => handleDelete(ds)}
                      className="rounded-lg border border-rose-500/30 p-1.5 text-rose-500 hover:bg-rose-500/10 disabled:opacity-50"
                      title="Delete dataset"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
