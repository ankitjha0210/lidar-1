import {
  Dataset,
  MeasurementRecord,
  ObjectDetectionResult,
  PointCloudPreviewData,
  ReconstructionResult,
  ScanSession,
  TerrainAnalysisResult,
} from '@/types/lidar';

const DEFAULT_API_URL = (
  process.env.NEXT_PUBLIC_API_URL || ''
).replace(/\/+$/, '');

export const STORAGE_API_URL_KEY = 'terrascan_api_url';

export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(STORAGE_API_URL_KEY);
    if (saved && saved.trim()) {
      return saved.trim().replace(/\/+$/, '');
    }
    if (DEFAULT_API_URL) return DEFAULT_API_URL;
    if (
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1'
    ) {
      return 'http://127.0.0.1:8000';
    }
    // On Vercel or any public host without NEXT_PUBLIC_API_URL, use built-in Next.js /api routes
    return '';
  }
  return DEFAULT_API_URL || 'http://127.0.0.1:8000';
}

export function getWsBaseUrl(): string {
  const apiUrl = getApiBaseUrl();
  if (!apiUrl) return '';
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(STORAGE_API_URL_KEY);
    if (saved && saved.trim()) {
      return apiUrl.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
    }
  }
  if (process.env.NEXT_PUBLIC_WS_URL) {
    return process.env.NEXT_PUBLIC_WS_URL.replace(/\/+$/, '');
  }
  return apiUrl.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
}

export function setCustomApiUrl(url: string): void {
  if (typeof window === 'undefined') return;
  const cleaned = url.trim().replace(/\/+$/, '');
  if (cleaned) {
    window.localStorage.setItem(STORAGE_API_URL_KEY, cleaned);
  } else {
    window.localStorage.removeItem(STORAGE_API_URL_KEY);
  }
}

export const API_BASE_URL = DEFAULT_API_URL;

export const WS_BASE_URL =
  process.env.NEXT_PUBLIC_WS_URL ||
  DEFAULT_API_URL.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');

export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function fetchWithTimeout<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs = 30000
): Promise<T> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${getApiBaseUrl()}${path}`, {
      ...options,
      signal: controller.signal,
    });

    if (!response.ok) {
      let detail = `Request failed (${response.status})`;
      try {
        const errData = await response.json();
        detail = errData.detail || errData.message || detail;
      } catch {
        // ignore non-JSON body
      }
      throw new ApiError(detail, response.status);
    }

    return (await response.json()) as T;
  } catch (err: unknown) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(
        `Request timed out after ${Math.round(timeoutMs / 1000)}s. Backend may be busy or offline.`,
        408
      );
    }
    throw new ApiError(
      err instanceof Error ? err.message : 'Unable to reach backend server.',
      0
    );
  } finally {
    clearTimeout(id);
  }
}

export const api = {
  health: () =>
    fetchWithTimeout<{
      status: string;
      app: string;
      database: string;
      open3d_available: boolean;
      torch_available: boolean;
      laspy_available: boolean;
      dataset_count: number;
    }>('/api/health', {}, 5000),

  // Datasets
  listDatasets: () => fetchWithTimeout<Dataset[]>('/api/datasets'),

  getDataset: (id: string) => fetchWithTimeout<Dataset>(`/api/datasets/${id}`),

  uploadDataset: async (file: File, name?: string): Promise<Dataset> => {
    const formData = new FormData();
    formData.append('file', file);
    if (name) formData.append('name', name);

    return fetchWithTimeout<Dataset>(
      '/api/datasets/upload',
      {
        method: 'POST',
        body: formData,
      },
      120000
    );
  },

  loadSampleDataset: (sampleKey: string) =>
    fetchWithTimeout<Dataset>(`/api/datasets/sample/${sampleKey}`, {
      method: 'POST',
    }),

  renameDataset: (id: string, name: string) =>
    fetchWithTimeout<Dataset>(`/api/datasets/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    }),

  deleteDataset: (id: string) =>
    fetchWithTimeout<{ deleted: boolean; id: string }>(`/api/datasets/${id}`, {
      method: 'DELETE',
    }),

  getPointCloudPreview: (id: string, maxPoints = 150000) =>
    fetchWithTimeout<PointCloudPreviewData>(
      `/api/datasets/${id}/points?max_points=${maxPoints}`,
      {},
      45000
    ),

  getDownloadUrl: (id: string) => `${getApiBaseUrl()}/api/datasets/${id}/download`,

  // Object Detection
  runObjectDetection: (datasetId: string, useNeural = true) =>
    fetchWithTimeout<ObjectDetectionResult>(
      `/api/datasets/${datasetId}/detect`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ use_neural_classifier: useNeural }),
      },
      120000
    ),

  getLatestObjectDetection: (datasetId: string) =>
    fetchWithTimeout<ObjectDetectionResult | null>(
      `/api/datasets/${datasetId}/detect`
    ),

  // Terrain Analysis
  runTerrainAnalysis: (datasetId: string, gridSize = 64) =>
    fetchWithTimeout<TerrainAnalysisResult>(
      `/api/datasets/${datasetId}/terrain`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grid_size: gridSize }),
      },
      120000
    ),

  getLatestTerrainAnalysis: (datasetId: string) =>
    fetchWithTimeout<TerrainAnalysisResult | null>(
      `/api/datasets/${datasetId}/terrain`
    ),

  // 3D Reconstruction
  runReconstruction: (
    datasetId: string,
    method: 'poisson' | 'ball_pivoting' | 'alpha_shape' = 'poisson',
    depth = 7
  ) =>
    fetchWithTimeout<ReconstructionResult>(
      `/api/datasets/${datasetId}/reconstruct`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, depth }),
      },
      120000
    ),

  getLatestReconstruction: (datasetId: string) =>
    fetchWithTimeout<ReconstructionResult | null>(
      `/api/datasets/${datasetId}/reconstruct`
    ),

  // Measurements
  listMeasurements: (datasetId: string) =>
    fetchWithTimeout<MeasurementRecord[]>(`/api/datasets/${datasetId}/measurements`),

  createMeasurement: (
    datasetId: string,
    payload: {
      measurement_type: MeasurementRecord['measurement_type'];
      label: string;
      points: Array<[number, number, number]>;
      notes?: string;
    }
  ) =>
    fetchWithTimeout<MeasurementRecord>(
      `/api/datasets/${datasetId}/measurements`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    ),

  deleteMeasurement: (measurementId: string) =>
    fetchWithTimeout<{ deleted: boolean }>(`/api/measurements/${measurementId}`, {
      method: 'DELETE',
    }),

  // Scan Sessions
  listScanSessions: () => fetchWithTimeout<ScanSession[]>('/api/scans'),

  createScanSession: (payload: {
    session_name: string;
    sensor_type: string;
    integration_pathway: string;
  }) =>
    fetchWithTimeout<ScanSession>('/api/scans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  controlScanSession: (
    sessionId: string,
    action: 'start' | 'pause' | 'resume' | 'stop'
  ) =>
    fetchWithTimeout<ScanSession>(`/api/scans/${sessionId}/control`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    }),

  finalizeScanToDataset: (sessionId: string, datasetName?: string) =>
    fetchWithTimeout<Dataset>(`/api/scans/${sessionId}/finalize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: datasetName }),
    }),

  // Reports
  getReportPreview: (datasetId: string) =>
    fetchWithTimeout<Record<string, unknown>>(`/api/datasets/${datasetId}/report/json`),

  getReportDownloadUrl: (datasetId: string, format: 'pdf' | 'csv' | 'json') =>
    `${getApiBaseUrl()}/api/datasets/${datasetId}/report/${format}`,
};
