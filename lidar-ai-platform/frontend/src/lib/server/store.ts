import fs from 'fs';
import path from 'path';
import os from 'os';
import {
  Dataset,
  MeasurementRecord,
  ObjectDetectionResult,
  ReconstructionResult,
  ScanSession,
  TerrainAnalysisResult,
} from '@/types/lidar';

const ROOT = path.join(os.tmpdir(), 'terrascan-vercel-data');
const CLOUDS_DIR = path.join(ROOT, 'clouds');
const DB_FILE = path.join(ROOT, 'store.json');

export interface StoredPointCloud {
  positions: number[]; // flat [x,y,z,...]
  colors: number[] | null;
  intensities: number[] | null;
}

interface StoreState {
  datasets: Dataset[];
  detections: Record<string, ObjectDetectionResult>;
  terrains: Record<string, TerrainAnalysisResult>;
  reconstructions: Record<string, ReconstructionResult>;
  measurements: Record<string, MeasurementRecord[]>;
  scans: ScanSession[];
  scanPoints: Record<string, number[]>;
}

function ensureDirs() {
  fs.mkdirSync(CLOUDS_DIR, { recursive: true });
}

function readStore(): StoreState {
  ensureDirs();
  if (!fs.existsSync(DB_FILE)) {
    return {
      datasets: [],
      detections: {},
      terrains: {},
      reconstructions: {},
      measurements: {},
      scans: [],
      scanPoints: {},
    };
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    return JSON.parse(raw) as StoreState;
  } catch {
    return {
      datasets: [],
      detections: {},
      terrains: {},
      reconstructions: {},
      measurements: {},
      scans: [],
      scanPoints: {},
    };
  }
}

function writeStore(state: StoreState) {
  ensureDirs();
  fs.writeFileSync(DB_FILE, JSON.stringify(state), 'utf-8');
}

export function listDatasets(): Dataset[] {
  return readStore().datasets;
}

export function getDataset(id: string): Dataset | null {
  return readStore().datasets.find((d) => d.id === id) || null;
}

export function saveDataset(ds: Dataset, cloud: StoredPointCloud): Dataset {
  const state = readStore();
  state.datasets = [ds, ...state.datasets.filter((d) => d.id !== ds.id)];
  writeStore(state);
  fs.writeFileSync(
    path.join(CLOUDS_DIR, `${ds.id}.json`),
    JSON.stringify(cloud),
    'utf-8'
  );
  return ds;
}

export function renameDataset(id: string, name: string): Dataset | null {
  const state = readStore();
  const ds = state.datasets.find((d) => d.id === id);
  if (!ds) return null;
  ds.name = name;
  ds.updated_at = new Date().toISOString();
  writeStore(state);
  return ds;
}

export function deleteDataset(id: string): boolean {
  const state = readStore();
  const exists = state.datasets.some((d) => d.id === id);
  if (!exists) return false;
  state.datasets = state.datasets.filter((d) => d.id !== id);
  delete state.detections[id];
  delete state.terrains[id];
  delete state.reconstructions[id];
  delete state.measurements[id];
  writeStore(state);
  const cloudPath = path.join(CLOUDS_DIR, `${id}.json`);
  if (fs.existsSync(cloudPath)) fs.unlinkSync(cloudPath);
  return true;
}

export function loadCloud(id: string): StoredPointCloud | null {
  ensureDirs();
  const cloudPath = path.join(CLOUDS_DIR, `${id}.json`);
  if (!fs.existsSync(cloudPath)) return null;
  return JSON.parse(fs.readFileSync(cloudPath, 'utf-8')) as StoredPointCloud;
}

export function saveDetection(id: string, res: ObjectDetectionResult) {
  const state = readStore();
  state.detections[id] = res;
  writeStore(state);
}

export function getDetection(id: string): ObjectDetectionResult | null {
  return readStore().detections[id] || null;
}

export function saveTerrain(id: string, res: TerrainAnalysisResult) {
  const state = readStore();
  state.terrains[id] = res;
  writeStore(state);
}

export function getTerrain(id: string): TerrainAnalysisResult | null {
  return readStore().terrains[id] || null;
}

export function saveReconstruction(id: string, res: ReconstructionResult) {
  const state = readStore();
  state.reconstructions[id] = res;
  writeStore(state);
}

export function getReconstruction(id: string): ReconstructionResult | null {
  return readStore().reconstructions[id] || null;
}

export function listMeasurements(id: string): MeasurementRecord[] {
  return readStore().measurements[id] || [];
}

export function addMeasurement(id: string, m: MeasurementRecord): MeasurementRecord {
  const state = readStore();
  const arr = state.measurements[id] || [];
  state.measurements[id] = [m, ...arr];
  writeStore(state);
  return m;
}

export function removeMeasurement(measurementId: string): boolean {
  const state = readStore();
  let removed = false;
  for (const dsId of Object.keys(state.measurements)) {
    const before = state.measurements[dsId].length;
    state.measurements[dsId] = state.measurements[dsId].filter(
      (m) => m.id !== measurementId
    );
    if (state.measurements[dsId].length < before) removed = true;
  }
  if (removed) writeStore(state);
  return removed;
}

export function listScans(): ScanSession[] {
  return readStore().scans;
}

export function saveScan(scan: ScanSession): ScanSession {
  const state = readStore();
  state.scans = [scan, ...state.scans.filter((s) => s.id !== scan.id)];
  writeStore(state);
  return scan;
}

export function getScan(id: string): ScanSession | null {
  return readStore().scans.find((s) => s.id === id) || null;
}

export function appendScanPoints(id: string, flatPts: number[]): ScanSession | null {
  const state = readStore();
  const scan = state.scans.find((s) => s.id === id);
  if (!scan) return null;
  if (scan.status === 'idle') scan.status = 'scanning';
  const cur = state.scanPoints[id] || [];
  state.scanPoints[id] = cur.concat(flatPts);
  scan.point_count = Math.floor(state.scanPoints[id].length / 3);
  scan.updated_at = new Date().toISOString();
  writeStore(state);
  return scan;
}

export function getScanPoints(id: string): number[] {
  return readStore().scanPoints[id] || [];
}
