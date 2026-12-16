'use client';

import React from 'react';
import {
  LayoutDashboard,
  Radio,
  Box,
  Database,
  ScanSearch,
  Mountain,
  Layers,
  Ruler,
  FileText,
  Settings,
  ChevronLeft,
  ChevronRight,
  Radar,
} from 'lucide-react';
import { NavSection } from '@/types/lidar';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'live-scan', label: 'Live LiDAR Scanning', icon: Radio },
  { id: 'viewer', label: '3D Point Cloud Viewer', icon: Box },
  { id: 'datasets', label: 'Dataset Management', icon: Database },
  { id: 'detection', label: 'AI Object Detection', icon: ScanSearch },
  { id: 'terrain', label: 'Terrain Analysis', icon: Mountain },
  { id: 'reconstruction', label: '3D Reconstruction', icon: Layers },
  { id: 'measurements', label: 'Measurement Tools', icon: Ruler },
  { id: 'reports', label: 'Reports', icon: FileText },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({
  activeSection,
  onSelectSection,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex flex-col border-r border-slate-200 bg-white transition-all duration-200 dark:border-slate-800/80 dark:bg-obsidian-900 lg:static ${
          collapsed ? 'w-20' : 'w-64'
        } ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800/80">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-500 to-indigo-600 text-white shadow-lg shadow-cyan-500/20">
              <Radar className="h-5 w-5" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  TerraScan AI
                </p>
                <p className="truncate text-[10px] font-medium uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                  LiDAR Workbench
                </p>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleCollapse}
            className="hidden rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 lg:inline-flex"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectSection(item.id);
                  onCloseMobile();
                }}
                title={collapsed ? item.label : undefined}
                className={`group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-cyan-500/15 text-cyan-700 ring-1 ring-cyan-500/30 dark:bg-cyan-500/10 dark:text-cyan-300'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive
                      ? 'text-cyan-600 dark:text-cyan-400'
                      : 'text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200'
                  }`}
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {!collapsed && (
          <div className="border-t border-slate-200 p-3 dark:border-slate-800/80">
            <div className="rounded-lg bg-slate-100 p-2.5 text-xs dark:bg-slate-800/60">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                Engine Stack
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Open3D · PyTorch · Three.js · FastAPI
              </p>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
