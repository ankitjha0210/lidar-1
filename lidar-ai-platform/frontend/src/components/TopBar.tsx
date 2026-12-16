'use client';

import React from 'react';
import {
  Menu,
  Sun,
  Moon,
  Server,
  ShieldAlert,
  ShieldCheck,
  Database,
  RefreshCw,
} from 'lucide-react';
import { Dataset, DeviceCompatibilityReport } from '@/types/lidar';

interface TopBarProps {
  sectionTitle: string;
  darkMode: boolean;
  onToggleTheme: () => void;
  onOpenMobileMenu: () => void;
  backendOnline: boolean;
  compatibility: DeviceCompatibilityReport | null;
  datasets: Dataset[];
  activeDatasetId: string | null;
  onSelectDataset: (id: string) => void;
  onRefreshData: () => void;
  isRefreshing: boolean;
}

export function TopBar({
  sectionTitle,
  darkMode,
  onToggleTheme,
  onOpenMobileMenu,
  backendOnline,
  compatibility,
  datasets,
  activeDatasetId,
  onSelectDataset,
  onRefreshData,
  isRefreshing,
}: TopBarProps) {
  const compatBadge = () => {
    if (!compatibility) return null;
    if (compatibility.level === 'GREEN') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5" />
          LiDAR Ready
        </span>
      );
    }
    if (compatibility.level === 'YELLOW') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-600 dark:text-amber-400">
          <ShieldAlert className="h-3.5 w-3.5" />
          Bridge Required
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-600 dark:text-rose-400">
        <ShieldAlert className="h-3.5 w-3.5" />
        No Local LiDAR
      </span>
    );
  };

  return (
    <header className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 dark:border-slate-800/80 dark:bg-obsidian-900 lg:px-6">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
          aria-label="Open navigation menu"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100 sm:text-lg">
            {sectionTitle}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        {/* Active Dataset Picker */}
        <div className="hidden items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700/80 dark:bg-slate-800/60 md:flex">
          <Database className="h-3.5 w-3.5 text-cyan-500" />
          <select
            value={activeDatasetId || ''}
            onChange={(e) => onSelectDataset(e.target.value)}
            className="max-w-[200px] bg-transparent text-xs font-medium text-slate-800 outline-none dark:text-slate-200"
            aria-label="Select active dataset"
          >
            {datasets.length === 0 ? (
              <option value="" className="dark:bg-slate-900">
                No datasets loaded
              </option>
            ) : (
              datasets.map((ds) => (
                <option key={ds.id} value={ds.id} className="dark:bg-slate-900">
                  {ds.name} ({ds.point_count.toLocaleString()} pts)
                </option>
              ))
            )}
          </select>
        </div>

        {/* Compatibility indicator */}
        <div className="hidden sm:block">{compatBadge()}</div>

        {/* Backend status */}
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
            backendOnline
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400'
          }`}
        >
          <Server className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">
            {backendOnline ? 'API Online' : 'API Offline'}
          </span>
        </span>

        <button
          type="button"
          onClick={onRefreshData}
          disabled={isRefreshing}
          className="rounded-lg border border-slate-200 p-2 text-slate-600 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700/80 dark:text-slate-300 dark:hover:bg-slate-800"
          title="Refresh workspace data"
        >
          <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          className="rounded-lg border border-slate-200 p-2 text-slate-600 transition hover:bg-slate-100 dark:border-slate-700/80 dark:text-slate-300 dark:hover:bg-slate-800"
          title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>
    </header>
  );
}
