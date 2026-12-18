'use client';

import React, { useState } from 'react';
import { Sun, Moon, Server, Sliders, RotateCcw, Check } from 'lucide-react';
import { ViewerSettings } from '@/types/lidar';
import { getApiBaseUrl, getWsBaseUrl, setCustomApiUrl } from '@/lib/api';

interface SettingsSectionProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  viewerSettings: ViewerSettings;
  onUpdateViewerSettings: (next: ViewerSettings) => void;
  backendOnline: boolean;
  backendInfo: Record<string, unknown> | null;
}

const DEFAULT_SETTINGS: ViewerSettings = {
  pointSize: 0.08,
  colorMode: 'elevation',
  backgroundColor: '#070b12',
  showGrid: true,
  showAxes: true,
  showBoundingBoxes: true,
  maxRenderPoints: 150000,
};

export function SettingsSection({
  darkMode,
  onToggleTheme,
  viewerSettings,
  onUpdateViewerSettings,
  backendOnline,
  backendInfo,
}: SettingsSectionProps) {
  const [apiInput, setApiInput] = useState<string>(() => getApiBaseUrl());
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSaveBackendUrl = () => {
    setCustomApiUrl(apiInput);
    setSavedNotice(true);
    setTimeout(() => {
      window.location.reload();
    }, 400);
  };

  const handleResetBackendUrl = () => {
    setCustomApiUrl('');
    window.location.reload();
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Appearance */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-obsidian-900">
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Interface Appearance
        </h3>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Switch between engineering dark workspace and high-contrast light mode.
        </p>

        <div className="mt-4 flex items-center justify-between rounded-lg border border-slate-200 p-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            {darkMode ? (
              <Moon className="h-5 w-5 text-cyan-400" />
            ) : (
              <Sun className="h-5 w-5 text-amber-500" />
            )}
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Color Theme: {darkMode ? 'Engineering Dark' : 'Daylight Mode'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Applied across dashboard panels and charts
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
          >
            Toggle Theme
          </button>
        </div>
      </div>

      {/* 3D Engine Defaults */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-obsidian-900">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-cyan-500" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              3D Point Cloud Performance & Rendering
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onUpdateViewerSettings(DEFAULT_SETTINGS)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Defaults
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              Max WebGL Render Budget ({viewerSettings.maxRenderPoints.toLocaleString()} points)
            </label>
            <input
              type="range"
              min={20000}
              max={400000}
              step={10000}
              value={viewerSettings.maxRenderPoints}
              onChange={(e) =>
                onUpdateViewerSettings({
                  ...viewerSettings,
                  maxRenderPoints: Number(e.target.value),
                })
              }
              className="mt-2 w-full accent-cyan-500"
            />
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Large datasets are spatially subsampled server-side to prevent WebGL GPU memory exhaustion.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              Default Point Size ({viewerSettings.pointSize.toFixed(2)} m)
            </label>
            <input
              type="range"
              min={0.02}
              max={0.4}
              step={0.01}
              value={viewerSettings.pointSize}
              onChange={(e) =>
                onUpdateViewerSettings({
                  ...viewerSettings,
                  pointSize: Number(e.target.value),
                })
              }
              className="mt-2 w-full accent-cyan-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              Default Color Mapping
            </label>
            <select
              value={viewerSettings.colorMode}
              onChange={(e) =>
                onUpdateViewerSettings({
                  ...viewerSettings,
                  colorMode: e.target.value as ViewerSettings['colorMode'],
                })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="elevation">Elevation (Hypsometric Z)</option>
              <option value="rgb">RGB (Point Colors)</option>
              <option value="intensity">Return Intensity</option>
              <option value="classification">AI / Ground Classification</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              Viewport Background
            </label>
            <div className="mt-1.5 flex items-center gap-2">
              {['#070b12', '#111827', '#1e293b', '#f1f5f9'].map((bg) => (
                <button
                  key={bg}
                  type="button"
                  onClick={() =>
                    onUpdateViewerSettings({
                      ...viewerSettings,
                      backgroundColor: bg,
                    })
                  }
                  className={`h-8 w-8 rounded-lg border-2 ${
                    viewerSettings.backgroundColor === bg
                      ? 'border-cyan-500'
                      : 'border-slate-400/30'
                  }`}
                  style={{ backgroundColor: bg }}
                  title={bg}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Backend Connection Diagnostics */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-obsidian-900">
        <div className="flex items-center gap-2">
          <Server className="h-4 w-4 text-cyan-500" />
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Backend Endpoints & Runtime Status
          </h3>
        </div>
        <div className="mt-4 space-y-3 text-xs">
          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <label className="block font-medium text-slate-700 dark:text-slate-200">
              Custom Public Backend URL (for Vercel deployments)
            </label>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Paste your Render / Railway / Fly.io FastAPI URL (e.g. https://terrascan-lidar-backend.onrender.com) and click Save.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <input
                type="url"
                value={apiInput}
                onChange={(e) => setApiInput(e.target.value)}
                placeholder="https://your-backend.onrender.com"
                className="min-w-[240px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={handleSaveBackendUrl}
                className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-3 py-1.5 font-semibold text-white hover:bg-cyan-500"
              >
                <Check className="h-3.5 w-3.5" />
                {savedNotice ? 'Saved!' : 'Save & Reconnect'}
              </button>
              <button
                type="button"
                onClick={handleResetBackendUrl}
                className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Reset
              </button>
            </div>
          </div>

          <div className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
            <span className="text-slate-500 dark:text-slate-400">REST API URL</span>
            <code className="font-mono text-slate-800 dark:text-cyan-300">
              {getApiBaseUrl()}
            </code>
          </div>
          <div className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
            <span className="text-slate-500 dark:text-slate-400">WebSocket Stream URL</span>
            <code className="font-mono text-slate-800 dark:text-cyan-300">
              {getWsBaseUrl()}
            </code>
          </div>
          <div className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
            <span className="text-slate-500 dark:text-slate-400">Health Check</span>
            <span
              className={`font-semibold ${
                backendOnline ? 'text-emerald-500' : 'text-rose-500'
              }`}
            >
              {backendOnline ? 'Connected' : 'Unreachable'}
            </span>
          </div>
          {backendInfo && (
            <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-300">
              {JSON.stringify(backendInfo, null, 2)}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
