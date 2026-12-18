import {
  BoundingBox3D,
  Dataset,
  MeasurementRecord,
  ObjectDetectionResult,
  PointCloudPreviewData,
  ReconstructionResult,
  TerrainAnalysisResult,
} from '@/types/lidar';

const DB_NAME = 'terrascan_browser_db';
const DB_VERSION = 1;
const STORE_DATASETS = 'datasets';
const STORE_CLOUDS = 'clouds';
const STORE_ANALYSIS = 'analysis';

interface BrowserCloud {
  positions: number[];
  colors: number[] | null;
  intensities: number[] | null;
}

interface BrowserAnalysisBundle {
  detection?: ObjectDetectionResult;
  terrain?: TerrainAnalysisResult;
  reconstruction?: ReconstructionResult;
  measurements?: MeasurementRecord[];
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DATASETS)) {
        db.createObjectStore(STORE_DATASETS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CLOUDS)) {
        db.createObjectStore(STORE_CLOUDS);
      }
      if (!db.objectStoreNames.contains(STORE_ANALYSIS)) {
        db.createObjectStore(STORE_ANALYSIS);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(storeName: string, value: unknown, key?: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    if (key !== undefined) store.put(value, key);
    else store.put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function computeBBox(positions: number[]): BoundingBox3D {
  const n = Math.floor(positions.length / 3);
  if (n === 0) {
    return {
      min_x: 0, min_y: 0, min_z: 0,
      max_x: 0, max_y: 0, max_z: 0,
      size_x: 0, size_y: 0, size_z: 0,
      center: [0, 0, 0],
    };
  }
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    if (x < minX) minX = x; if (y < minY) minY = y; if (z < minZ) minZ = z;
    if (x > maxX) maxX = x; if (y > maxY) maxY = y; if (z > maxZ) maxZ = z;
  }
  return {
    min_x: Number(minX.toFixed(4)),
    min_y: Number(minY.toFixed(4)),
    min_z: Number(minZ.toFixed(4)),
    max_x: Number(maxX.toFixed(4)),
    max_y: Number(maxY.toFixed(4)),
    max_z: Number(maxZ.toFixed(4)),
    size_x: Number((maxX - minX).toFixed(4)),
    size_y: Number((maxY - minY).toFixed(4)),
    size_z: Number((maxZ - minZ).toFixed(4)),
    center: [
      Number(((minX + maxX) / 2).toFixed(4)),
      Number(((minY + maxY) / 2).toFixed(4)),
      Number(((minZ + maxZ) / 2).toFixed(4)),
    ],
  };
}

export async function parsePointCloudInBrowser(
  filename: string,
  buffer: ArrayBuffer,
  maxStoredPoints = 200000
): Promise<{ cloud: BrowserCloud; originalPointCount: number }> {
  const ext = '.' + (filename.split('.').pop()?.toLowerCase() || '');
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder('utf-8');

  if (ext === '.xyz') {
    const text = decoder.decode(bytes);
    const lines = text.split(/\r?\n/);
    const totalApprox = lines.length;
    const stride = Math.max(1, Math.floor(totalApprox / maxStoredPoints));
    const positions: number[] = [];
    const colors: number[] = [];
    let hasColors = false;
    let validCount = 0;

    for (let i = 0; i < lines.length; i++) {
      const s = lines[i].trim();
      if (!s || s.startsWith('#') || s.startsWith('//')) continue;
      const parts = s.replace(/,/g, ' ').split(/\s+/);
      if (parts.length < 3) continue;
      const x = Number(parts[0]), y = Number(parts[1]), z = Number(parts[2]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      validCount++;
      if ((validCount - 1) % stride !== 0) continue;
      positions.push(x, y, z);
      if (parts.length >= 6) {
        const r = Number(parts[3]), g = Number(parts[4]), b = Number(parts[5]);
        if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
          hasColors = true;
          const scale = r > 1 || g > 1 || b > 1 ? 255 : 1;
          colors.push(r / scale, g / scale, b / scale);
        }
      }
    }
    if (positions.length === 0) throw new Error('XYZ file contains no valid 3D coordinates.');
    return {
      cloud: { positions, colors: hasColors && colors.length === positions.length ? colors : null, intensities: null },
      originalPointCount: validCount,
    };
  }

  if (ext === '.ply') {
    // Find end_header in first 8KB
    const headChunk = decoder.decode(bytes.slice(0, Math.min(bytes.length, 8192)));
    const endIdx = headChunk.indexOf('end_header');
    if (endIdx === -1) throw new Error('Invalid PLY file: missing end_header.');
    const headerText = headChunk.slice(0, endIdx);
    const isAscii = headerText.includes('format ascii');
    const isBinaryLE = headerText.includes('format binary_little_endian');
    if (!isAscii && !isBinaryLE) {
      throw new Error('Unsupported PLY encoding (use ASCII or binary_little_endian).');
    }

    let vertexCount = 0;
    const props: Array<{ type: string; name: string }> = [];
    let inVertex = false;
    for (const line of headerText.split(/\r?\n/)) {
      const t = line.trim();
      if (t.startsWith('element vertex ')) {
        vertexCount = parseInt(t.split(/\s+/)[2], 10);
        inVertex = true;
      } else if (t.startsWith('element ')) {
        inVertex = false;
      } else if (inVertex && t.startsWith('property ')) {
        const p = t.split(/\s+/);
        if (p.length >= 3 && p[1] !== 'list') props.push({ type: p[1], name: p[2] });
      }
    }

    const xIdx = props.findIndex((p) => p.name === 'x');
    const yIdx = props.findIndex((p) => p.name === 'y');
    const zIdx = props.findIndex((p) => p.name === 'z');
    const rIdx = props.findIndex((p) => p.name === 'red');
    const gIdx = props.findIndex((p) => p.name === 'green');
    const bIdx = props.findIndex((p) => p.name === 'blue');
    if (xIdx === -1 || yIdx === -1 || zIdx === -1 || vertexCount <= 0) {
      throw new Error('PLY missing x/y/z vertex properties.');
    }

    let offset = endIdx + 'end_header'.length;
    while (offset < bytes.length && (bytes[offset] === 10 || bytes[offset] === 13)) offset++;

    const step = Math.max(1, Math.floor(vertexCount / maxStoredPoints));
    const positions: number[] = [];
    const colors: number[] = [];
    const hasColors = rIdx !== -1 && gIdx !== -1 && bIdx !== -1;

    if (isAscii) {
      const lines = decoder.decode(bytes.slice(offset)).split(/\r?\n/);
      for (let i = 0; i < Math.min(vertexCount, lines.length); i += step) {
        const parts = lines[i].trim().split(/\s+/);
        if (parts.length < 3) continue;
        const x = Number(parts[xIdx]), y = Number(parts[yIdx]), z = Number(parts[zIdx]);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
        positions.push(x, y, z);
        if (hasColors) {
          const r = Number(parts[rIdx]), g = Number(parts[gIdx]), b = Number(parts[bIdx]);
          const sc = r > 1 || g > 1 || b > 1 ? 255 : 1;
          colors.push(r / sc, g / sc, b / sc);
        }
      }
    } else {
      const view = new DataView(buffer);
      const typeSize = (t: string) =>
        t === 'double' || t === 'float64' ? 8 :
        t === 'float' || t === 'float32' || t === 'int' || t === 'int32' || t === 'uint' || t === 'uint32' ? 4 :
        t === 'short' || t === 'int16' || t === 'ushort' || t === 'uint16' ? 2 : 1;
      const readVal = (off: number, t: string) => {
        if (t === 'double' || t === 'float64') return view.getFloat64(off, true);
        if (t === 'float' || t === 'float32') return view.getFloat32(off, true);
        if (t === 'int' || t === 'int32') return view.getInt32(off, true);
        if (t === 'uint' || t === 'uint32') return view.getUint32(off, true);
        if (t === 'short' || t === 'int16') return view.getInt16(off, true);
        if (t === 'ushort' || t === 'uint16') return view.getUint16(off, true);
        if (t === 'char' || t === 'int8') return view.getInt8(off);
        return view.getUint8(off);
      };
      const propOffsets: number[] = [];
      let stride = 0;
      for (const p of props) {
        propOffsets.push(stride);
        stride += typeSize(p.type);
      }
      for (let i = 0; i < vertexCount; i += step) {
        const base = offset + i * stride;
        if (base + stride > bytes.length) break;
        const x = readVal(base + propOffsets[xIdx], props[xIdx].type);
        const y = readVal(base + propOffsets[yIdx], props[yIdx].type);
        const z = readVal(base + propOffsets[zIdx], props[zIdx].type);
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
          positions.push(x, y, z);
          if (hasColors) {
            const r = readVal(base + propOffsets[rIdx], props[rIdx].type);
            const g = readVal(base + propOffsets[gIdx], props[gIdx].type);
            const b = readVal(base + propOffsets[bIdx], props[bIdx].type);
            const sc = r > 1 || g > 1 || b > 1 ? 255 : 1;
            colors.push(r / sc, g / sc, b / sc);
          }
        }
      }
    }
    if (positions.length === 0) throw new Error('PLY file contains no valid points.');
    return { cloud: { positions, colors: hasColors ? colors : null, intensities: null }, originalPointCount: vertexCount };
  }

  if (ext === '.las') {
    if (bytes.length < 227 || decoder.decode(bytes.slice(0, 4)) !== 'LASF') {
      throw new Error('Invalid LAS file header.');
    }
    const view = new DataView(buffer);
    const offsetToPoints = view.getUint32(96, true);
    const recordLength = view.getUint16(105, true);
    let numPoints = view.getUint32(107, true);
    // LAS 1.4 stores 64-bit extended_number_of_point_records at byte 247 when legacy uint32 is 0
    if (numPoints === 0 && bytes.length >= 255) {
      numPoints = Number(view.getBigUint64(247, true));
    }
    if (numPoints === 0 && recordLength > 0 && bytes.length > offsetToPoints) {
      numPoints = Math.floor((bytes.length - offsetToPoints) / recordLength);
    }
    const xScale = view.getFloat64(131, true);
    const yScale = view.getFloat64(139, true);
    const zScale = view.getFloat64(147, true);
    const xOffset = view.getFloat64(155, true);
    const yOffset = view.getFloat64(163, true);
    const zOffset = view.getFloat64(171, true);

    const step = Math.max(1, Math.floor(numPoints / maxStoredPoints));
    const positions: number[] = [];
    for (let i = 0; i < numPoints; i += step) {
      const off = offsetToPoints + i * recordLength;
      if (off + 12 > bytes.length) break;
      positions.push(
        view.getInt32(off, true) * xScale + xOffset,
        view.getInt32(off + 4, true) * yScale + yOffset,
        view.getInt32(off + 8, true) * zScale + zOffset
      );
    }
    if (positions.length === 0) throw new Error('LAS file contains no readable points.');
    return { cloud: { positions, colors: null, intensities: null }, originalPointCount: numPoints };
  }

  if (ext === '.laz') {
    if (bytes.length < 227 || decoder.decode(bytes.slice(0, 4)) !== 'LASF') {
      throw new Error('Invalid LAZ file header.');
    }
    const view = new DataView(buffer);
    const xScale = view.getFloat64(131, true);
    const yScale = view.getFloat64(139, true);
    const zScale = view.getFloat64(147, true);
    const xOffset = view.getFloat64(155, true);
    const yOffset = view.getFloat64(163, true);
    const zOffset = view.getFloat64(171, true);

    const { createLazPerf } = await import('laz-perf');
    const lp = await createLazPerf({
      locateFile: (p: string) => (p.endsWith('.wasm') ? '/laz-perf.wasm' : p),
    });

    const dataPtr = lp._malloc(bytes.length);
    let pointPtr = 0;
    const laszip = new lp.LASZip();
    const positions: number[] = [];
    let count = 0;

    try {
      lp.HEAPU8.set(bytes, dataPtr);
      laszip.open(dataPtr, bytes.length);
      count = laszip.getCount();
      const pointLength = laszip.getPointLength();
      pointPtr = lp._malloc(pointLength);

      const step = Math.max(1, Math.floor(count / maxStoredPoints));
      for (let i = 0; i < count; i++) {
        laszip.getPoint(pointPtr);
        if (i % step !== 0) continue;
        const dv = new DataView(lp.HEAPU8.buffer, pointPtr, 12);
        positions.push(
          dv.getInt32(0, true) * xScale + xOffset,
          dv.getInt32(4, true) * yScale + yOffset,
          dv.getInt32(8, true) * zScale + zOffset
        );
      }
    } finally {
      if (pointPtr) lp._free(pointPtr);
      lp._free(dataPtr);
      laszip.delete();
    }

    if (positions.length === 0) throw new Error('LAZ file contains no readable points.');
    return { cloud: { positions, colors: null, intensities: null }, originalPointCount: count };
  }

  if (ext === '.pcd') {
    const text = decoder.decode(bytes);
    const dataIdx = text.indexOf('DATA ascii');
    if (dataIdx === -1) {
      throw new Error('Binary PCD requires the Python Open3D backend (connect in Settings) or convert to ASCII PCD / PLY.');
    }
    const lines = text.slice(dataIdx).split(/\r?\n/).slice(1);
    const step = Math.max(1, Math.floor(lines.length / maxStoredPoints));
    const positions: number[] = [];
    let validCount = 0;
    for (let i = 0; i < lines.length; i++) {
      const parts = lines[i].trim().split(/\s+/);
      if (parts.length < 3) continue;
      const x = Number(parts[0]), y = Number(parts[1]), z = Number(parts[2]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      validCount++;
      if ((validCount - 1) % step !== 0) continue;
      positions.push(x, y, z);
    }
    if (positions.length === 0) throw new Error('PCD file contains no valid points.');
    return { cloud: { positions, colors: null, intensities: null }, originalPointCount: validCount };
  }

  throw new Error(
    `Compressed/proprietary format '${ext}' requires the Python Open3D/laspy backend. Connect a Render backend in Settings, or upload .PLY, .LAS, .XYZ, or ASCII .PCD.`
  );
}

export async function saveBrowserDataset(
  file: File,
  customName?: string
): Promise<Dataset> {
  const buffer = await file.arrayBuffer();
  const { cloud, originalPointCount } = await parsePointCloudInBrowser(file.name, buffer);
  const bbox = computeBBox(cloud.positions);
  const id = `local-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const ext = (file.name.split('.').pop()?.toLowerCase() || 'xyz');
  const stem = file.name.replace(/\.[^/.]+$/, '').slice(0, 80) || 'lidar_dataset';

  const ds: Dataset = {
    id,
    name: customName?.trim() || stem,
    original_filename: file.name,
    file_format: ext,
    file_size_bytes: file.size,
    point_count: originalPointCount,
    has_colors: cloud.colors !== null,
    has_normals: false,
    has_intensity: false,
    has_classification: false,
    bounding_box: bbox,
    source_type: 'browser_upload',
    status: 'ready',
    created_at: now,
    updated_at: now,
  };

  await idbPut(STORE_DATASETS, ds);
  await idbPut(STORE_CLOUDS, cloud, id);
  return ds;
}

export async function listBrowserDatasets(): Promise<Dataset[]> {
  if (typeof indexedDB === 'undefined') return [];
  return idbGetAll<Dataset>(STORE_DATASETS);
}

export async function getBrowserDataset(id: string): Promise<Dataset | null> {
  return idbGet<Dataset>(STORE_DATASETS, id);
}

export async function renameBrowserDataset(id: string, name: string): Promise<Dataset | null> {
  const ds = await idbGet<Dataset>(STORE_DATASETS, id);
  if (!ds) return null;
  ds.name = name;
  ds.updated_at = new Date().toISOString();
  await idbPut(STORE_DATASETS, ds);
  return ds;
}

export async function deleteBrowserDataset(id: string): Promise<boolean> {
  await idbDelete(STORE_DATASETS, id);
  await idbDelete(STORE_CLOUDS, id);
  await idbDelete(STORE_ANALYSIS, id);
  return true;
}

export async function getBrowserPointCloudPreview(
  id: string,
  maxPoints: number
): Promise<PointCloudPreviewData> {
  const ds = await idbGet<Dataset>(STORE_DATASETS, id);
  const cloud = await idbGet<BrowserCloud>(STORE_CLOUDS, id);
  if (!ds || !cloud) throw new Error('Dataset not found in browser storage.');
  const total = Math.floor(cloud.positions.length / 3);
  if (total <= maxPoints) {
    return {
      dataset_id: id,
      total_points: ds.point_count,
      sampled_points: total,
      positions: cloud.positions,
      colors: cloud.colors,
      intensities: cloud.intensities,
      bounding_box: ds.bounding_box || computeBBox(cloud.positions),
    };
  }
  const step = total / maxPoints;
  const positions: number[] = [];
  const colors: number[] | null = cloud.colors ? [] : null;
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.min(Math.floor(i * step), total - 1);
    positions.push(cloud.positions[idx * 3], cloud.positions[idx * 3 + 1], cloud.positions[idx * 3 + 2]);
    if (colors && cloud.colors) {
      colors.push(cloud.colors[idx * 3], cloud.colors[idx * 3 + 1], cloud.colors[idx * 3 + 2]);
    }
  }
  return {
    dataset_id: id,
    total_points: ds.point_count,
    sampled_points: Math.floor(positions.length / 3),
    positions,
    colors,
    intensities: null,
    bounding_box: ds.bounding_box || computeBBox(cloud.positions),
  };
}

export async function getBrowserAnalysis(id: string): Promise<BrowserAnalysisBundle> {
  return (await idbGet<BrowserAnalysisBundle>(STORE_ANALYSIS, id)) || {};
}

export async function saveBrowserAnalysis(
  id: string,
  patch: Partial<BrowserAnalysisBundle>
): Promise<void> {
  const cur = await getBrowserAnalysis(id);
  await idbPut(STORE_ANALYSIS, { ...cur, ...patch }, id);
}

export async function getBrowserCloudPayload(id: string): Promise<{
  dataset: Dataset;
  cloud: BrowserCloud;
} | null> {
  const ds = await idbGet<Dataset>(STORE_DATASETS, id);
  const cloud = await idbGet<BrowserCloud>(STORE_CLOUDS, id);
  if (!ds || !cloud) return null;
  return { dataset: ds, cloud };
}
