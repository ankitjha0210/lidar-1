'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Sidebar } from '@/components/Sidebar';
import { TopBar } from '@/components/TopBar';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ToastContainer } from '@/components/ToastContainer';
import { OverviewSection } from '@/components/sections/OverviewSection';
import { SettingsSection } from '@/components/sections/SettingsSection';
import { DatasetsSection } from '@/components/sections/DatasetsSection';
import { PointCloudViewerSection } from '@/components/sections/PointCloudViewerSection';
import { ObjectDetectionSection } from '@/components/sections/ObjectDetectionSection';
import { TerrainAnalysisSection } from '@/components/sections/TerrainAnalysisSection';
import { ReconstructionSection } from '@/components/sections/ReconstructionSection';
import { MeasurementsSection } from '@/components/sections/MeasurementsSection';
import { ReportsSection } from '@/components/sections/ReportsSection';
import { LiveScanSection } from '@/components/sections/LiveScanSection';
import { api } from '@/lib/api';
import { checkDeviceCompatibility } from '@/lib/compatibility';
import {
  Dataset,
  DeviceCompatibilityReport,
  NavSection,
  ObjectDetectionResult,
  TerrainAnalysisResult,
  ToastMessage,
  ViewerSettings,
} from '@/types/lidar';

const SECTION_TITLES: Record<NavSection, string> = {
  overview: 'System Overview',
  'live-scan': 'Live LiDAR Scanning & Hardware Compatibility',
  viewer: '3D Point Cloud Workspace',
  datasets: 'Dataset Upload & Management',
  detection: 'AI-Powered 3D Object Detection',
  terrain: 'Advanced Terrain Analysis (DEM / DSM / DTM)',
  reconstruction: '3D Surface & Environment Reconstruction',
  measurements: 'Interactive 3D Measurement Tools',
  reports: 'Engineering Reports & Data Export',
  settings: 'Platform Settings & Diagnostics',
};

export default function LidarPlatformDashboard() {
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(true);

  const [backendOnline, setBackendOnline] = useState(false);
  const [backendInfo, setBackendInfo] = useState<{
    status: string;
    app: string;
    database: string;
    open3d_available: boolean;
    torch_available: boolean;
    laspy_available: boolean;
    dataset_count: number;
  } | null>(null);

  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [activeDatasetId, setActiveDatasetId] = useState<string | null>(null);
  const [detectionResult, setDetectionResult] =
    useState<ObjectDetectionResult | null>(null);
  const [terrainResult, setTerrainResult] =
    useState<TerrainAnalysisResult | null>(null);
  const [compatibility, setCompatibility] =
    useState<DeviceCompatibilityReport | null>(null);

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadingSample, setLoadingSample] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [viewerSettings, setViewerSettings] = useState<ViewerSettings>({
    pointSize: 0.08,
    colorMode: 'elevation',
    backgroundColor: '#070b12',
    showGrid: true,
    showAxes: true,
    showBoundingBoxes: true,
    maxRenderPoints: 150000,
  });

  const addToast = useCallback(
    (type: ToastMessage['type'], title: string, message: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setToasts((prev) => [...prev.slice(-4), { id, type, title, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 6000);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  const refreshWorkspace = useCallback(async () => {
    setIsRefreshing(true);
    let online = false;
    try {
      const health = await api.health();
      online = true;
      setBackendOnline(true);
      setBackendInfo(health);

      const list = await api.listDatasets();
      setDatasets(list);
      setActiveDatasetId((current) => {
        if (current && list.some((d) => d.id === current)) return current;
        return list.length > 0 ? list[0].id : null;
      });
    } catch {
      online = false;
      setBackendOnline(false);
      setBackendInfo(null);
    } finally {
      const compat = await checkDeviceCompatibility(online);
      setCompatibility(compat);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    refreshWorkspace();
  }, [refreshWorkspace]);

  const activeDataset =
    datasets.find((d) => d.id === activeDatasetId) || null;

  // Load cached detection/terrain summaries when active dataset changes
  useEffect(() => {
    if (!activeDatasetId || !backendOnline) {
      setDetectionResult(null);
      setTerrainResult(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const [det, ter] = await Promise.all([
          api.getLatestObjectDetection(activeDatasetId).catch(() => null),
          api.getLatestTerrainAnalysis(activeDatasetId).catch(() => null),
        ]);
        if (!cancelled) {
          setDetectionResult(det);
          setTerrainResult(ter);
        }
      } catch {
        // ignore non-critical background fetch errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeDatasetId, backendOnline]);

  const handleLoadSample = async (sampleKey: string) => {
    setLoadingSample(sampleKey);
    try {
      const created = await api.loadSampleDataset(sampleKey);
      await refreshWorkspace();
      setActiveDatasetId(created.id);
      addToast(
        'success',
        'Sample Dataset Ready',
        `Loaded ${created.name} (${created.point_count.toLocaleString()} points).`
      );
      setActiveSection('viewer');
    } catch (err) {
      addToast(
        'error',
        'Sample Load Failed',
        err instanceof Error ? err.message : 'Unable to generate sample dataset.'
      );
    } finally {
      setLoadingSample(null);
    }
  };

  const renderSection = () => {
    switch (activeSection) {
      case 'overview':
        return (
          <OverviewSection
            datasets={datasets}
            activeDataset={activeDataset}
            detectionResult={detectionResult}
            terrainResult={terrainResult}
            backendOnline={backendOnline}
            backendInfo={backendInfo}
            compatibility={compatibility}
            onNavigate={setActiveSection}
            onLoadSample={handleLoadSample}
            loadingSample={loadingSample}
          />
        );
      case 'live-scan':
        return (
          <LiveScanSection
            compatibility={compatibility}
            onRefreshCompatibility={refreshWorkspace}
            viewerSettings={viewerSettings}
            onDatasetFinalized={async (id) => {
              await refreshWorkspace();
              setActiveDatasetId(id);
              setActiveSection('viewer');
            }}
            onNavigateToDatasets={() => setActiveSection('datasets')}
            onNotify={addToast}
          />
        );
      case 'viewer':
        return (
          <PointCloudViewerSection
            activeDataset={activeDataset}
            settings={viewerSettings}
            onUpdateSettings={setViewerSettings}
            detectedObjects={detectionResult?.objects ?? []}
            onNavigateToDatasets={() => setActiveSection('datasets')}
          />
        );
      case 'datasets':
        return (
          <DatasetsSection
            datasets={datasets}
            activeDatasetId={activeDatasetId}
            onSelectAndOpen={(id) => {
              setActiveDatasetId(id);
              setActiveSection('viewer');
            }}
            onRefresh={refreshWorkspace}
            onLoadSample={handleLoadSample}
            loadingSample={loadingSample}
            onNotify={addToast}
          />
        );
      case 'detection':
        return (
          <ObjectDetectionSection
            activeDataset={activeDataset}
            detectionResult={detectionResult}
            onDetectionUpdated={setDetectionResult}
            viewerSettings={viewerSettings}
            onNotify={addToast}
          />
        );
      case 'terrain':
        return (
          <TerrainAnalysisSection
            activeDataset={activeDataset}
            terrainResult={terrainResult}
            onTerrainUpdated={setTerrainResult}
            onNotify={addToast}
          />
        );
      case 'reconstruction':
        return (
          <ReconstructionSection
            activeDataset={activeDataset}
            viewerSettings={viewerSettings}
            onNotify={addToast}
          />
        );
      case 'measurements':
        return (
          <MeasurementsSection
            activeDataset={activeDataset}
            viewerSettings={viewerSettings}
            onNotify={addToast}
          />
        );
      case 'reports':
        return (
          <ReportsSection
            activeDataset={activeDataset}
            onNotify={addToast}
          />
        );
      case 'settings':
        return (
          <SettingsSection
            darkMode={darkMode}
            onToggleTheme={() => setDarkMode((d) => !d)}
            viewerSettings={viewerSettings}
            onUpdateViewerSettings={setViewerSettings}
            backendOnline={backendOnline}
            backendInfo={backendInfo}
          />
        );
    }
  };

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-obsidian-950 dark:text-slate-100">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar
          sectionTitle={SECTION_TITLES[activeSection]}
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode((d) => !d)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          backendOnline={backendOnline}
          compatibility={compatibility}
          datasets={datasets}
          activeDatasetId={activeDatasetId}
          onSelectDataset={setActiveDatasetId}
          onRefreshData={refreshWorkspace}
          isRefreshing={isRefreshing}
        />

        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          <ErrorBoundary fallbackTitle={`Error in ${SECTION_TITLES[activeSection]}`}>
            {renderSection()}
          </ErrorBoundary>
        </main>
      </div>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
