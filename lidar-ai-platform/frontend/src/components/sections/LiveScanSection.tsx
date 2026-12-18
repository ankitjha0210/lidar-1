'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Radio,
  Play,
  Pause,
  Square,
  ShieldCheck,
  ShieldAlert,
  Smartphone,
  Cpu,
  Wifi,
  WifiOff,
  Save,
  Camera,
  AlertTriangle,
  Database,
  RefreshCw,
} from 'lucide-react';
import {
  DeviceCompatibilityReport,
  ScanSession,
  ViewerSettings,
} from '@/types/lidar';
import { getApiBaseUrl, getWsBaseUrl, api } from '@/lib/api';
import { PointCloudCanvas } from '@/components/viewer/PointCloudCanvas';

interface LiveScanSectionProps {
  compatibility: DeviceCompatibilityReport | null;
  onRefreshCompatibility: () => Promise<void>;
  viewerSettings: ViewerSettings;
  onDatasetFinalized: (datasetId: string) => Promise<void>;
  onNavigateToDatasets: () => void;
  onNotify: (
    type: 'success' | 'error' | 'warning' | 'info',
    title: string,
    message: string
  ) => void;
}

export function LiveScanSection({
  compatibility,
  onRefreshCompatibility,
  viewerSettings,
  onDatasetFinalized,
  onNavigateToDatasets,
  onNotify,
}: LiveScanSectionProps) {
  const [sessions, setSessions] = useState<ScanSession[]>([]);
  const [activeSession, setActiveSession] = useState<ScanSession | null>(null);
  const [sessionName, setSessionName] = useState('Field LiDAR Scan');
  const [pathway, setPathway] = useState('arkit_roomplan_bridge');
  const [sensorType, setSensorType] = useState('Apple LiDAR (ARKit / RoomPlan)');

  const [wsConnected, setWsConnected] = useState(false);
  const [livePoints, setLivePoints] = useState<number[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [busy, setBusy] = useState(false);

  // Experimental Camera-Based Depth Estimation state (strictly separated from LiDAR)
  const [camActive, setCamActive] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const depthCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadSessions = useCallback(async () => {
    try {
      const list = await api.listScanSessions();
      setSessions(list);
      if (!activeSession && list.length > 0) {
        setActiveSession(list[0]);
      }
    } catch {
      // backend offline handled gracefully
    }
  }, [activeSession]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  // Duration timer when scanning
  useEffect(() => {
    if (activeSession?.status !== 'scanning') return;
    const interval = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [activeSession?.status]);

  // WebSocket live stream subscription with auto-reconnection & cleanup
  useEffect(() => {
    const wsUrl = getWsBaseUrl();
    if (!activeSession || !wsUrl) {
      setWsConnected(false);
      return;
    }

    let unmounted = false;
    let attempt = 0;

    const connect = () => {
      if (unmounted) return;
      try {
        const ws = new WebSocket(`${wsUrl}/ws/scans/${activeSession.id}`);
        wsRef.current = ws;

        ws.onopen = () => {
          if (unmounted) return;
          attempt = 0;
          setWsConnected(true);
        };

        ws.onmessage = (event) => {
          if (unmounted) return;
          try {
            const msg = JSON.parse(event.data);
            if (msg.type === 'points' && Array.isArray(msg.points)) {
              setLivePoints((prev) => {
                // Keep capped buffer of 300k floats (100k points) for WebGL safety
                const combined = [...prev, ...msg.points];
                return combined.length > 300000
                  ? combined.slice(combined.length - 300000)
                  : combined;
              });
              setActiveSession((cur) =>
                cur
                  ? {
                      ...cur,
                      point_count: msg.total_points ?? cur.point_count,
                      status: msg.status ?? cur.status,
                    }
                  : cur
              );
            } else if (msg.type === 'status') {
              setActiveSession((cur) =>
                cur
                  ? {
                      ...cur,
                      status: msg.status ?? cur.status,
                      point_count: msg.point_count ?? cur.point_count,
                    }
                  : cur
              );
            }
          } catch {
            // ignore malformed frames
          }
        };

        ws.onclose = () => {
          if (unmounted) return;
          setWsConnected(false);
          const delay = Math.min(1000 * Math.pow(2, attempt), 10000);
          attempt += 1;
          reconnectTimerRef.current = setTimeout(connect, delay);
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch {
        setWsConnected(false);
      }
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [activeSession?.id]);

  // Cleanup camera stream on unmount
  useEffect(() => {
    return () => {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const handleCreateSession = async () => {
    setBusy(true);
    try {
      const created = await api.createScanSession({
        session_name: sessionName.trim() || 'Live LiDAR Scan',
        sensor_type: sensorType,
        integration_pathway: pathway,
      });
      setSessions((prev) => [created, ...prev]);
      setActiveSession(created);
      setLivePoints([]);
      setElapsedSeconds(0);
      onNotify(
        'success',
        'Scan Session Initialized',
        `Session ${created.id.slice(0, 8)} ready for sensor WebSocket/REST stream.`
      );
    } catch (err) {
      onNotify(
        'error',
        'Session Creation Failed',
        err instanceof Error ? err.message : 'Backend unavailable.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleControl = async (action: 'start' | 'pause' | 'resume' | 'stop') => {
    if (!activeSession) return;
    setBusy(true);
    try {
      const updated = await api.controlScanSession(activeSession.id, action);
      setActiveSession(updated);
      setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    } catch (err) {
      onNotify(
        'error',
        'Scan Control Error',
        err instanceof Error ? err.message : 'Unable to update scan status.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFinalize = async () => {
    if (!activeSession) return;
    setBusy(true);
    try {
      const ds = await api.finalizeScanToDataset(activeSession.id);
      onNotify(
        'success',
        'Scan Saved as Dataset',
        `Saved ${ds.point_count.toLocaleString()} points to "${ds.name}".`
      );
      await onDatasetFinalized(ds.id);
    } catch (err) {
      onNotify(
        'warning',
        'Cannot Finalize Scan',
        err instanceof Error ? err.message : 'No points captured yet.'
      );
    } finally {
      setBusy(false);
    }
  };

  // Experimental camera-only depth approximation (explicitly NOT LiDAR)
  const startExperimentalCamera = async () => {
    setCamError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCamError('Camera API is unavailable in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCamActive(true);
    } catch (err) {
      setCamError(
        err instanceof Error
          ? `Camera permission denied or unavailable: ${err.message}`
          : 'Camera permission denied.'
      );
      setCamActive(false);
    }
  };

  const stopExperimentalCamera = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setCamActive(false);
  };

  const capturePseudoDepthFrame = () => {
    const video = videoRef.current;
    const canvas = depthCanvasRef.current;
    if (!video || !canvas || video.videoWidth === 0) return;

    const w = 320;
    const h = 240;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;

    // Monocular gradient/luminance heuristic heatmap (NOT metric LiDAR)
    for (let i = 0; i < d.length; i += 4) {
      const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
      // Inferno-like false color
      d[i] = Math.round(Math.min(255, lum * 320));
      d[i + 1] = Math.round(Math.max(0, (lum - 0.35) * 340));
      d[i + 2] = Math.round(Math.max(20, (1 - lum) * 210));
    }
    ctx.putImageData(img, 0, 0);
  };

  const compatColorMap = {
    GREEN: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
    YELLOW: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
    RED: 'border-rose-500/40 bg-rose-500/10 text-rose-200',
  };

  return (
    <div className="space-y-6">
      {/* 1. Device Compatibility Checker */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-obsidian-900">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <Smartphone className="h-5 w-5 text-cyan-500" />
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Device & LiDAR Hardware Compatibility Checker
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Inspects browser APIs, WebXR depth support, camera permissions, and native sensor bridge readiness.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onRefreshCompatibility}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Re-check Hardware
          </button>
        </div>

        {compatibility && (
          <>
            <div
              className={`mt-4 flex flex-col justify-between gap-3 rounded-xl border p-4 sm:flex-row sm:items-center ${
                compatColorMap[compatibility.level]
              }`}
            >
              <div className="flex items-start gap-3">
                {compatibility.level === 'GREEN' ? (
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                ) : (
                  <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                )}
                <div>
                  <p className="text-xs font-bold tracking-wide">
                    STATUS: {compatibility.level} —{' '}
                    {compatibility.lidarHardwareAvailable
                      ? 'Compatible LiDAR Hardware Detected'
                      : compatibility.level === 'YELLOW'
                      ? 'Device Bridge Integration Required'
                      : 'Local LiDAR Hardware Unavailable'}
                  </p>
                  <p className="mt-1 text-xs opacity-90">{compatibility.summary}</p>
                </div>
              </div>

              {!compatibility.lidarHardwareAvailable && (
                <button
                  type="button"
                  onClick={onNavigateToDatasets}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Database className="h-3.5 w-3.5 text-cyan-400" />
                  Work with Uploaded Datasets
                </button>
              )}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-slate-500 dark:text-slate-400">Device / OS</p>
                <p className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {compatibility.deviceInfo.platform} (
                  {compatibility.deviceInfo.isIOS
                    ? 'iOS'
                    : compatibility.deviceInfo.isAndroid
                    ? 'Android'
                    : 'Desktop'}
                  )
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-slate-500 dark:text-slate-400">Browser & WebGL2</p>
                <p className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {compatibility.browserInfo.name} ·{' '}
                  {compatibility.browserInfo.webGL2Supported ? 'WebGL2 OK' : 'No WebGL2'}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-slate-500 dark:text-slate-400">Camera Permission</p>
                <p className="mt-1 font-semibold uppercase text-slate-900 dark:text-slate-100">
                  {compatibility.cameraPermission}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-slate-500 dark:text-slate-400">Streaming Bridge</p>
                <p className="mt-1 font-semibold uppercase text-slate-900 dark:text-slate-100">
                  {compatibility.connectionStatus}
                </p>
              </div>
            </div>
          </>
        )}
      </div>

      {/* 2. Live LiDAR Scan Session & Real-Time Stream Viewer */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-obsidian-900">
            <div className="flex items-center gap-2">
              <Radio className="h-4 w-4 text-cyan-500" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Live Sensor Bridge & Scan Session
              </h3>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300">
                  Integration Pathway
                </label>
                <select
                  value={pathway}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPathway(val);
                    if (val === 'arkit_roomplan_bridge') {
                      setSensorType('Apple LiDAR (ARKit / RoomPlan)');
                    } else if (val === 'arcore_depth_bridge') {
                      setSensorType('Android ARCore Depth API');
                    } else {
                      setSensorType('External Hardware LiDAR SDK');
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="arkit_roomplan_bridge">
                    Apple iOS (ARKit / RoomPlan Companion Bridge)
                  </option>
                  <option value="arcore_depth_bridge">
                    Android (ARCore Depth API Companion Bridge)
                  </option>
                  <option value="external_hardware_sdk">
                    External Hardware LiDAR (Ouster / Livox / Velodyne / ROS2)
                  </option>
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300">
                  Scan Session Name
                </label>
                <input
                  type="text"
                  value={sessionName}
                  onChange={(e) => setSessionName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleCreateSession}
                className="w-full rounded-lg bg-cyan-600 px-4 py-2 font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                Initialize New Scan Session
              </button>
            </div>

            {activeSession && (
              <div className="mt-5 space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    {activeSession.session_name}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      wsConnected
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-rose-500/15 text-rose-400'
                    }`}
                  >
                    {wsConnected ? (
                      <Wifi className="h-3 w-3" />
                    ) : (
                      <WifiOff className="h-3 w-3" />
                    )}
                    {wsConnected ? 'WS Connected' : 'WS Reconnecting'}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/70">
                    <p className="text-[10px] text-slate-500">STATE</p>
                    <p className="font-bold uppercase text-cyan-400">
                      {activeSession.status}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/70">
                    <p className="text-[10px] text-slate-500">DURATION</p>
                    <p className="font-mono font-bold">
                      {Math.floor(elapsedSeconds / 60)}:
                      {String(elapsedSeconds % 60).padStart(2, '0')}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/70">
                    <p className="text-[10px] text-slate-500">POINTS</p>
                    <p className="font-mono font-bold">
                      {activeSession.point_count.toLocaleString()}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy || activeSession.status === 'scanning'}
                    onClick={() =>
                      handleControl(
                        activeSession.status === 'paused' ? 'resume' : 'start'
                      )
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {activeSession.status === 'paused' ? 'Resume' : 'Start'}
                  </button>

                  <button
                    type="button"
                    disabled={busy || activeSession.status !== 'scanning'}
                    onClick={() => handleControl('pause')}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-40"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    Pause
                  </button>

                  <button
                    type="button"
                    disabled={busy || activeSession.status === 'stopped'}
                    onClick={() => handleControl('stop')}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-40"
                  >
                    <Square className="h-3.5 w-3.5" />
                    Stop
                  </button>
                </div>

                <button
                  type="button"
                  disabled={busy || activeSession.point_count === 0}
                  onClick={handleFinalize}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-400 hover:bg-cyan-500/20 disabled:opacity-40"
                >
                  <Save className="h-3.5 w-3.5" />
                  Finalize Stream & Save as Dataset
                </button>

                <div className="rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-300">
                  <p className="mb-1 flex items-center gap-1 text-cyan-400">
                    <Cpu className="h-3.5 w-3.5" /> Sensor Stream Endpoints:
                  </p>
                  <p className="break-all">
                    WS: {getWsBaseUrl() ? `${getWsBaseUrl()}/ws/scans/${activeSession.id}` : 'N/A (REST-only in Vercel serverless; connect Python backend for WS)'}
                  </p>
                  <p className="mt-1 break-all">
                    POST: {getApiBaseUrl() || (typeof window !== 'undefined' ? window.location.origin : '')}/api/scans/{activeSession.id}/ingest
                  </p>
                  <p className="mt-1 text-slate-500">
                    Payload: {'{"points": [[x, y, z], ...]}'}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Real-time 3D Stream Canvas */}
        <div className="flex h-[500px] flex-col rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-obsidian-900 xl:col-span-7">
          <div className="mb-2 flex items-center justify-between px-1 text-xs">
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              Real-Time Incoming Point-Cloud Stream
            </span>
            <span className="font-mono text-slate-500">
              Buffered: {Math.floor(livePoints.length / 3).toLocaleString()} live pts
            </span>
          </div>
          <div className="relative flex-1">
            <PointCloudCanvas
              preview={null}
              livePoints={livePoints}
              settings={viewerSettings}
              cameraPreset="iso"
              cameraTrigger={0}
            />
            {livePoints.length === 0 && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                <p className="rounded-lg bg-slate-950/80 px-4 py-2 text-xs text-slate-300 backdrop-blur">
                  Awaiting live LiDAR frames from ARKit / ARCore / External SDK bridge...
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Separated Experimental Camera-Based Depth Estimation */}
      <div className="rounded-xl border-2 border-amber-500/40 bg-amber-950/10 p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wide text-amber-400">
                CAMERA-BASED DEPTH ESTIMATION – NOT ACTUAL LiDAR
              </h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Experimental RGB visual relative-contrast map only. Does NOT measure metric laser time-of-flight distance and is never stored as LiDAR scan data.
              </p>
            </div>
          </div>

          <div className="flex gap-2">
            {!camActive ? (
              <button
                type="button"
                onClick={startExperimentalCamera}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-500"
              >
                <Camera className="h-4 w-4" />
                Enable Experimental Camera Preview
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={capturePseudoDepthFrame}
                  className="rounded-lg bg-cyan-600 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
                >
                  Estimate Relative Map
                </button>
                <button
                  type="button"
                  onClick={stopExperimentalCamera}
                  className="rounded-lg bg-slate-700 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-600"
                >
                  Stop Camera
                </button>
              </>
            )}
          </div>
        </div>

        {camError && (
          <p className="mt-3 rounded-lg bg-rose-500/15 px-3 py-2 text-xs text-rose-300">
            {camError}
          </p>
        )}

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="overflow-hidden rounded-lg border border-slate-700 bg-slate-950">
            <p className="bg-slate-900 px-3 py-1.5 text-[11px] font-medium text-slate-300">
              Standard RGB Camera Feed (Not LiDAR)
            </p>
            <video
              ref={videoRef}
              playsInline
              muted
              className="h-48 w-full object-cover"
            />
          </div>
          <div className="overflow-hidden rounded-lg border border-slate-700 bg-slate-950">
            <p className="bg-slate-900 px-3 py-1.5 text-[11px] font-medium text-amber-300">
              Experimental Relative Intensity Map (Non-Metric)
            </p>
            <canvas ref={depthCanvasRef} className="h-48 w-full object-contain" />
          </div>
        </div>
      </div>
    </div>
  );
}
