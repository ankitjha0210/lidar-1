import {
  Dataset,
  DetectedObject,
  MeasurementRecord,
  ModelRegistryStatus,
  NaturalLanguageQueryResult,
  ObjectDetectionResult,
  PointCloudPreviewData,
  ReconstructionResult,
  ScanSession,
  TerrainAnalysisResult,
} from '@/types/lidar';
import { buildSceneInsightsClient, queryObjectsClient } from '@/lib/sceneQuery';
import {
  deleteBrowserDataset,
  getBrowserAnalysis,
  getBrowserCloudPayload,
  getBrowserDataset,
  getBrowserPointCloudPreview,
  listBrowserDatasets,
  renameBrowserDataset,
  saveBrowserAnalysis,
  saveBrowserDataset,
} from '@/lib/browserEngine';
import {
  analyzeTerrainServerless,
  buildReportJson,
  computeMeasurementServerless,
  detectObjectsServerless,
  reconstructMeshServerless,
} from '@/lib/server/spatial';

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

const isBrowserLocalId = (id: string) => id.startsWith('local-');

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
  listDatasets: async () => {
    const [remote, local] = await Promise.all([
      fetchWithTimeout<Dataset[]>('/api/datasets'),
      listBrowserDatasets().catch(() => [] as Dataset[]),
    ]);
    return [...local, ...remote].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  },

  getDataset: async (id: string) => {
    if (isBrowserLocalId(id)) {
      const ds = await getBrowserDataset(id);
      if (!ds) throw new ApiError('Dataset not found.', 404);
      return ds;
    }
    return fetchWithTimeout<Dataset>(`/api/datasets/${id}`);
  },

  uploadDataset: async (file: File, name?: string): Promise<Dataset> => {
    // On Vercel serverless (same-origin ''), parse directly in browser + IndexedDB
    // so large LiDAR files (>4.5 MB) never hit Vercel's serverless body limit.
    if (getApiBaseUrl() === '') {
      return saveBrowserDataset(file, name);
    }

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

  renameDataset: async (id: string, name: string) => {
    if (isBrowserLocalId(id)) {
      const ds = await renameBrowserDataset(id, name);
      if (!ds) throw new ApiError('Dataset not found.', 404);
      return ds;
    }
    return fetchWithTimeout<Dataset>(`/api/datasets/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
  },

  deleteDataset: async (id: string) => {
    if (isBrowserLocalId(id)) {
      const deleted = await deleteBrowserDataset(id);
      return { deleted, id };
    }
    return fetchWithTimeout<{ deleted: boolean; id: string }>(`/api/datasets/${id}`, {
      method: 'DELETE',
    });
  },

  getPointCloudPreview: async (id: string, maxPoints = 150000) => {
    if (isBrowserLocalId(id)) {
      return getBrowserPointCloudPreview(id, maxPoints);
    }
    return fetchWithTimeout<PointCloudPreviewData>(
      `/api/datasets/${id}/points?max_points=${maxPoints}`,
      {},
      45000
    );
  },

  getDownloadUrl: (id: string) => `${getApiBaseUrl()}/api/datasets/${id}/download`,

  // Object Detection
  runObjectDetection: async (datasetId: string, useNeural = true) => {
    if (isBrowserLocalId(datasetId)) {
      const payload = await getBrowserCloudPayload(datasetId);
      if (!payload) throw new ApiError('Dataset not found.', 404);
      const res = detectObjectsServerless(datasetId, payload.cloud);
      await saveBrowserAnalysis(datasetId, { detection: res });
      return res;
    }
    return fetchWithTimeout<ObjectDetectionResult>(
      `/api/datasets/${datasetId}/detect`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ use_neural_classifier: useNeural }),
      },
      120000
    );
  },

  getLatestObjectDetection: async (datasetId: string) => {
    if (isBrowserLocalId(datasetId)) {
      const bundle = await getBrowserAnalysis(datasetId);
      return bundle.detection ?? null;
    }
    return fetchWithTimeout<ObjectDetectionResult | null>(
      `/api/datasets/${datasetId}/detect`
    );
  },

  // Terrain Analysis
  runTerrainAnalysis: async (datasetId: string, gridSize = 64) => {
    if (isBrowserLocalId(datasetId)) {
      const payload = await getBrowserCloudPayload(datasetId);
      if (!payload) throw new ApiError('Dataset not found.', 404);
      const res = analyzeTerrainServerless(datasetId, payload.cloud, gridSize);
      await saveBrowserAnalysis(datasetId, { terrain: res });
      return res;
    }
    return fetchWithTimeout<TerrainAnalysisResult>(
      `/api/datasets/${datasetId}/terrain`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grid_size: gridSize }),
      },
      120000
    );
  },

  getLatestTerrainAnalysis: async (datasetId: string) => {
    if (isBrowserLocalId(datasetId)) {
      const bundle = await getBrowserAnalysis(datasetId);
      return bundle.terrain ?? null;
    }
    return fetchWithTimeout<TerrainAnalysisResult | null>(
      `/api/datasets/${datasetId}/terrain`
    );
  },

  // 3D Reconstruction
  runReconstruction: async (
    datasetId: string,
    method: 'poisson' | 'ball_pivoting' | 'alpha_shape' = 'poisson',
    depth = 7
  ) => {
    if (isBrowserLocalId(datasetId)) {
      const payload = await getBrowserCloudPayload(datasetId);
      if (!payload) throw new ApiError('Dataset not found.', 404);
      const res = reconstructMeshServerless(datasetId, payload.cloud, method);
      await saveBrowserAnalysis(datasetId, { reconstruction: res });
      return res;
    }
    return fetchWithTimeout<ReconstructionResult>(
      `/api/datasets/${datasetId}/reconstruct`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, depth }),
      },
      120000
    );
  },

  getLatestReconstruction: async (datasetId: string) => {
    if (isBrowserLocalId(datasetId)) {
      const bundle = await getBrowserAnalysis(datasetId);
      return bundle.reconstruction ?? null;
    }
    return fetchWithTimeout<ReconstructionResult | null>(
      `/api/datasets/${datasetId}/reconstruct`
    );
  },

  // Measurements
  listMeasurements: async (datasetId: string) => {
    if (isBrowserLocalId(datasetId)) {
      const bundle = await getBrowserAnalysis(datasetId);
      return bundle.measurements ?? [];
    }
    return fetchWithTimeout<MeasurementRecord[]>(
      `/api/datasets/${datasetId}/measurements`
    );
  },

  createMeasurement: async (
    datasetId: string,
    payload: {
      measurement_type: MeasurementRecord['measurement_type'];
      label: string;
      points: Array<[number, number, number]>;
      notes?: string;
    }
  ) => {
    if (isBrowserLocalId(datasetId)) {
      const { value, unit, is_estimated } = computeMeasurementServerless(
        payload.measurement_type,
        payload.points
      );
      const rec: MeasurementRecord = {
        id: `local-m-${crypto.randomUUID()}`,
        dataset_id: datasetId,
        measurement_type: payload.measurement_type,
        label: payload.label,
        value,
        unit,
        is_estimated,
        points: payload.points,
        notes: payload.notes || '',
        created_at: new Date().toISOString(),
      };
      const bundle = await getBrowserAnalysis(datasetId);
      await saveBrowserAnalysis(datasetId, {
        measurements: [rec, ...(bundle.measurements || [])],
      });
      return rec;
    }
    return fetchWithTimeout<MeasurementRecord>(
      `/api/datasets/${datasetId}/measurements`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  },

  deleteMeasurement: async (measurementId: string) => {
    if (measurementId.startsWith('local-m-')) {
      const all = await listBrowserDatasets();
      for (const ds of all) {
        const b = await getBrowserAnalysis(ds.id);
        if (b.measurements?.some((m) => m.id === measurementId)) {
          await saveBrowserAnalysis(ds.id, {
            measurements: b.measurements.filter((m) => m.id !== measurementId),
          });
          return { deleted: true };
        }
      }
      return { deleted: false };
    }
    return fetchWithTimeout<{ deleted: boolean }>(`/api/measurements/${measurementId}`, {
      method: 'DELETE',
    });
  },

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
  getReportPreview: async (datasetId: string) => {
    if (isBrowserLocalId(datasetId)) {
      const ds = await getBrowserDataset(datasetId);
      if (!ds) throw new ApiError('Dataset not found.', 404);
      const b = await getBrowserAnalysis(datasetId);
      return buildReportJson(
        ds,
        b.detection ?? null,
        b.terrain ?? null,
        b.reconstruction ?? null,
        b.measurements ?? []
      ) as unknown as Record<string, unknown>;
    }
    return fetchWithTimeout<Record<string, unknown>>(
      `/api/datasets/${datasetId}/report/json`
    );
  },

  getReportDownloadUrl: (datasetId: string, format: 'pdf' | 'csv' | 'json') =>
    `${getApiBaseUrl()}/api/datasets/${datasetId}/report/${format}`,

  // Open-Vocabulary NL Search, Unknown Classification, 2D Vision, Models
  getModelsStatus: () => fetchWithTimeout<ModelRegistryStatus>('/api/models'),

  queryDetectedObjects: async (
    datasetId: string,
    query: string,
    localObjects: DetectedObject[],
    hasColors: boolean
  ): Promise<NaturalLanguageQueryResult> => {
    if (isBrowserLocalId(datasetId) || getApiBaseUrl() === '') {
      return queryObjectsClient(localObjects, query, hasColors);
    }
    return fetchWithTimeout<NaturalLanguageQueryResult>(
      `/api/datasets/${datasetId}/query`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
      }
    );
  },

  classifyUnknownObject: async (
    datasetId: string,
    objectId: string,
    category: string,
    notes = 'Manually classified by user'
  ): Promise<void> => {
    if (isBrowserLocalId(datasetId) || getApiBaseUrl() === '') {
      const bundle = await getBrowserAnalysis(datasetId);
      if (bundle.detection) {
        bundle.detection.objects = bundle.detection.objects.map((o) =>
          o.id === objectId
            ? {
                ...o,
                category,
                classification_method: 'manual_user_classification',
                is_estimated: false,
                status_tier: 'confirmed',
                confidence: 1.0,
                label_note: notes,
              }
            : o
        );
        const counts: Record<string, number> = {};
        for (const o of bundle.detection.objects) {
          counts[o.category] = (counts[o.category] || 0) + 1;
        }
        bundle.detection.category_counts = counts;
        bundle.detection.scene_understanding = buildSceneInsightsClient(
          bundle.detection.objects
        );
        await saveBrowserAnalysis(datasetId, { detection: bundle.detection });
      }
      return;
    }

    await fetchWithTimeout(`/api/objects/${objectId}/classify`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, notes }),
    });
  },

  segment2dImage: async (file: File, prompts: string, confidence = 0.15) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('prompts', prompts);
    formData.append('confidence', String(confidence));
    return fetchWithTimeout<{
      modality: string;
      model_used: string;
      image_size: [number, number];
      detections: Array<{
        label: string;
        confidence: number;
        modality: string;
        bbox_px: [number, number, number, number];
      }>;
      overlay_png_base64: string | null;
      note: string;
    }>('/api/vision/segment', { method: 'POST', body: formData }, 60000);
  },
};
