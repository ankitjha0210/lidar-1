import {
  Dataset,
  DetectedObject,
  MeasurementRecord,
  ObjectDetectionResult,
  ReconstructionResult,
  TerrainAnalysisResult,
} from '@/types/lidar';
import { StoredPointCloud } from './store';
import { computeBoundingBox } from './pointcloud';
import { buildSceneInsightsClient } from '@/lib/sceneQuery';

const newId = () => crypto.randomUUID();

export function detectObjectsServerless(
  datasetId: string,
  cloud: StoredPointCloud
): ObjectDetectionResult {
  const pts = cloud.positions;
  const cols = cloud.colors;
  const n = Math.floor(pts.length / 3);
  const bbox = computeBoundingBox(pts);

  // Estimate local ground elevation via 10th percentile on a coarse 16x16 grid
  const gSize = 16;
  const spanX = Math.max(bbox.size_x, 1);
  const spanY = Math.max(bbox.size_y, 1);
  const cellZ: number[][] = Array.from({ length: gSize * gSize }, () => []);

  for (let i = 0; i < n; i++) {
    const x = pts[i * 3];
    const y = pts[i * 3 + 1];
    const z = pts[i * 3 + 2];
    const cx = Math.min(gSize - 1, Math.max(0, Math.floor(((x - bbox.min_x) / spanX) * (gSize - 1))));
    const cy = Math.min(gSize - 1, Math.max(0, Math.floor(((y - bbox.min_y) / spanY) * (gSize - 1))));
    cellZ[cy * gSize + cx].push(z);
  }

  const groundGrid = new Float32Array(gSize * gSize);
  for (let c = 0; c < gSize * gSize; c++) {
    const arr = cellZ[c];
    if (arr.length === 0) {
      groundGrid[c] = bbox.min_z;
    } else {
      arr.sort((a, b) => a - b);
      groundGrid[c] = arr[Math.floor(arr.length * 0.12)];
    }
  }

  // Filter above-ground points and collect road points
  const voxelSize = 1.35;
  const voxelMap = new Map<string, number[]>();
  const roadPts: number[] = [];

  for (let i = 0; i < n; i++) {
    const x = pts[i * 3];
    const y = pts[i * 3 + 1];
    const z = pts[i * 3 + 2];
    const cx = Math.min(gSize - 1, Math.max(0, Math.floor(((x - bbox.min_x) / spanX) * (gSize - 1))));
    const cy = Math.min(gSize - 1, Math.max(0, Math.floor(((y - bbox.min_y) / spanY) * (gSize - 1))));
    const gz = groundGrid[cy * gSize + cx];

    if (z - gz > 0.45) {
      const vx = Math.floor(x / voxelSize);
      const vy = Math.floor(y / voxelSize);
      const vz = Math.floor(z / voxelSize);
      const key = `${vx},${vy},${vz}`;
      const list = voxelMap.get(key);
      if (list) list.push(i);
      else voxelMap.set(key, [i]);
    } else if (cols) {
      const r = cols[i * 3];
      const g = cols[i * 3 + 1];
      const b = cols[i * 3 + 2];
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      if (sat < 0.09 && (r + g + b) / 3 < 0.45) {
        roadPts.push(i);
      }
    }
  }

  const objects: DetectedObject[] = [];

  if (roadPts.length >= 200) {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const idx of roadPts) {
      const x = pts[idx * 3], y = pts[idx * 3 + 1], z = pts[idx * 3 + 2];
      if (x < minX) minX = x; if (y < minY) minY = y; if (z < minZ) minZ = z;
      if (x > maxX) maxX = x; if (y > maxY) maxY = y; if (z > maxZ) maxZ = z;
    }
    if (Math.max(maxX - minX, maxY - minY) >= 12) {
      objects.push({
        id: newId(),
        dataset_id: datasetId,
        category: 'Road',
        classification_method: 'geometric_heuristic',
        is_estimated: true,
        confidence: 0.78,
        center: [
          Number(((minX + maxX) / 2).toFixed(3)),
          Number(((minY + maxY) / 2).toFixed(3)),
          Number(((minZ + maxZ) / 2).toFixed(3)),
        ],
        dimensions: [
          Number((maxX - minX).toFixed(3)),
          Number((maxY - minY).toFixed(3)),
          Number(Math.max(maxZ - minZ, 0.15).toFixed(3)),
        ],
        min_bounds: [Number(minX.toFixed(3)), Number(minY.toFixed(3)), Number(minZ.toFixed(3))],
        max_bounds: [Number(maxX.toFixed(3)), Number(maxY.toFixed(3)), Number(maxZ.toFixed(3))],
        point_count: roadPts.length,
        label_note: 'Low-roughness planar road corridor (estimated)',
      });
    }
  }

  // 3D Connected Components over occupied voxels
  const visited = new Set<string>();
  const neighbors: number[][] = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (dx !== 0 || dy !== 0 || dz !== 0) neighbors.push([dx, dy, dz]);
      }
    }
  }

  for (const startKey of Array.from(voxelMap.keys())) {
    if (visited.has(startKey)) continue;
    const queue = [startKey];
    visited.add(startKey);
    const clusterIndices: number[] = [];

    while (queue.length > 0) {
      const k = queue.pop()!;
      const idxs = voxelMap.get(k);
      if (idxs) {
        for (const id of idxs) clusterIndices.push(id);
      }
      const [vx, vy, vz] = k.split(',').map(Number);
      for (const [dx, dy, dz] of neighbors) {
        const nk = `${vx + dx},${vy + dy},${vz + dz}`;
        if (!visited.has(nk) && voxelMap.has(nk)) {
          visited.add(nk);
          queue.push(nk);
        }
      }
    }

    if (clusterIndices.length < 25) continue;

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let greenHits = 0;
    let rSum = 0, gSum = 0, bSum = 0;

    for (const idx of clusterIndices) {
      const x = pts[idx * 3], y = pts[idx * 3 + 1], z = pts[idx * 3 + 2];
      if (x < minX) minX = x; if (y < minY) minY = y; if (z < minZ) minZ = z;
      if (x > maxX) maxX = x; if (y > maxY) maxY = y; if (z > maxZ) maxZ = z;
      if (cols) {
        const r = cols[idx * 3], g = cols[idx * 3 + 1], b = cols[idx * 3 + 2];
        rSum += r; gSum += g; bSum += b;
        if (g > r * 1.1 && g > b * 1.1) greenHits++;
      }
    }

    const dx = maxX - minX;
    const dy = maxY - minY;
    const dz = maxZ - minZ;
    if (Math.max(dx, dy, dz) < 0.35) continue;

    const horizMin = Math.min(dx, dy);
    const horizMax = Math.max(dx, dy);
    const footprint = dx * dy;
    const greenRatio = greenHits / clusterIndices.length;
    const meanRgb: [number, number, number] | null = cols
      ? [
          Number((rSum / clusterIndices.length).toFixed(3)),
          Number((gSum / clusterIndices.length).toFixed(3)),
          Number((bSum / clusterIndices.length).toFixed(3)),
        ]
      : null;

    let category = 'Unknown Object – Requires Classification';
    let confidence = 0.58;
    let statusTier: DetectedObject['status_tier'] = 'unknown';
    let note = 'Unrecognized 3D cluster; manual classification recommended';

    if (dz >= 4.2 && horizMax <= 1.6) {
      category = 'Pole';
      confidence = 0.84;
      statusTier = 'probable';
      note = 'Slender vertical linear structure (estimated)';
    } else if (dz >= 3.0 && footprint >= 18 && greenRatio < 0.35) {
      category = 'Building';
      confidence = 0.86;
      statusTier = 'probable';
      note = 'Large rectilinear building structure (estimated)';
    } else if (dz >= 3.2 && (greenRatio > 0.22 || horizMax >= 1.8)) {
      category = 'Tree';
      confidence = greenRatio > 0.22 ? 0.85 : 0.74;
      statusTier = confidence >= 0.78 ? 'probable' : 'uncertain';
      note = 'Elevated vegetated canopy cluster (estimated)';
    } else if (dz >= 1.1 && dz <= 3.6 && horizMax >= 2.5 && horizMax <= 11 && horizMin >= 1.3 && horizMin <= 3.8) {
      category = 'Vehicle';
      confidence = 0.8;
      statusTier = 'probable';
      note = 'Vehicle-scale ground-level cuboid (estimated)';
    } else if (dz >= 1.1 && dz <= 2.2 && horizMax <= 1.3) {
      category = 'Person';
      confidence = 0.72;
      statusTier = 'uncertain';
      note = 'Human-scale vertical cluster (estimated)';
    } else if (dz <= 2.5 && footprint >= 1.2) {
      category = 'Rock';
      confidence = 0.68;
      statusTier = 'uncertain';
      note = 'Low irregular outcrop / boulder cluster (estimated)';
    }

    objects.push({
      id: newId(),
      dataset_id: datasetId,
      category,
      classification_method: 'geometric_heuristic',
      is_estimated: true,
      status_tier: statusTier,
      mean_rgb: meanRgb,
      confidence,
      center: [
        Number(((minX + maxX) / 2).toFixed(3)),
        Number(((minY + maxY) / 2).toFixed(3)),
        Number(((minZ + maxZ) / 2).toFixed(3)),
      ],
      dimensions: [
        Number(dx.toFixed(3)),
        Number(dy.toFixed(3)),
        Number(dz.toFixed(3)),
      ],
      min_bounds: [Number(minX.toFixed(3)), Number(minY.toFixed(3)), Number(minZ.toFixed(3))],
      max_bounds: [Number(maxX.toFixed(3)), Number(maxY.toFixed(3)), Number(maxZ.toFixed(3))],
      point_count: clusterIndices.length,
      label_note: note,
    });

    if (objects.length >= 100) break;
  }

  const category_counts: Record<string, number> = {};
  for (const obj of objects) {
    category_counts[obj.category] = (category_counts[obj.category] || 0) + 1;
  }

  return {
    dataset_id: datasetId,
    job_id: newId(),
    total_objects: objects.length,
    category_counts,
    scene_understanding: buildSceneInsightsClient(objects),
    model_info: {
      neural_model: 'Geometric 3D Voxel Clustering (Vercel Serverless Engine)',
      geometric_pipeline: '3D Voxel Connected Components + Morphometric Classifier',
      weights_loaded: false,
      note: 'Estimated classifications from 3D voxel clustering (connect Python backend for Open3D RANSAC/DBSCAN + PyTorch PointNet).',
    },
    objects,
    created_at: new Date().toISOString(),
  };
}

export function analyzeTerrainServerless(
  datasetId: string,
  cloud: StoredPointCloud,
  gridSize = 48
): TerrainAnalysisResult {
  const pts = cloud.positions;
  const n = Math.floor(pts.length / 3);
  const bbox = computeBoundingBox(pts);
  const rows = Math.max(16, Math.min(gridSize, 96));
  const cols = rows;
  const spanX = Math.max(bbox.size_x, 1);
  const spanY = Math.max(bbox.size_y, 1);
  const resX = spanX / cols;
  const resY = spanY / rows;

  const cells: number[][] = Array.from({ length: rows * cols }, () => []);
  let zSum = 0;
  for (let i = 0; i < n; i++) {
    const x = pts[i * 3], y = pts[i * 3 + 1], z = pts[i * 3 + 2];
    zSum += z;
    const c = Math.min(cols - 1, Math.max(0, Math.floor(((x - bbox.min_x) / spanX) * (cols - 1))));
    const r = Math.min(rows - 1, Math.max(0, Math.floor(((y - bbox.min_y) / spanY) * (rows - 1))));
    cells[r * cols + c].push(z);
  }

  const zMean = zSum / Math.max(n, 1);
  let varSum = 0;
  for (let i = 0; i < n; i++) {
    const dz = pts[i * 3 + 2] - zMean;
    varSum += dz * dz;
  }
  const zStd = Math.sqrt(varSum / Math.max(n, 1));

  const dem: number[][] = Array.from({ length: rows }, () => Array(cols).fill(NaN));
  const dsm: number[][] = Array.from({ length: rows }, () => Array(cols).fill(NaN));
  const dtmRaw: number[][] = Array.from({ length: rows }, () => Array(cols).fill(NaN));

  let groundPts = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const arr = cells[r * cols + c];
      if (arr.length === 0) continue;
      arr.sort((a, b) => a - b);
      dem[r][c] = arr[Math.floor(arr.length * 0.5)];
      dsm[r][c] = arr[Math.floor(arr.length * 0.95)];
      const low = arr[Math.floor(arr.length * 0.1)];
      dtmRaw[r][c] = low;
      for (const zv of arr) if (zv <= low + 0.45) groundPts++;
    }
  }

  const fillNearest = (mat: number[][]) => {
    const valid: Array<[number, number, number]> = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!Number.isNaN(mat[r][c])) valid.push([r, c, mat[r][c]]);
      }
    }
    if (valid.length === 0) return;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!Number.isNaN(mat[r][c])) continue;
        let bestD = Infinity;
        let bestV = zMean;
        for (const [vr, vc, vv] of valid) {
          const d = (vr - r) * (vr - r) + (vc - c) * (vc - c);
          if (d < bestD) {
            bestD = d;
            bestV = vv;
          }
        }
        mat[r][c] = bestV;
      }
    }
  };

  fillNearest(dem);
  fillNearest(dsm);
  fillNearest(dtmRaw);

  const dtm: number[][] = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (__, c) => {
      let m = dtmRaw[r][c];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const rr = Math.min(rows - 1, Math.max(0, r + dr));
          const cc = Math.min(cols - 1, Math.max(0, c + dc));
          if (dtmRaw[rr][cc] < m) m = dtmRaw[rr][cc];
        }
      }
      return Number(m.toFixed(3));
    })
  );

  const groundRatio = groundPts / Math.max(n, 1);
  const dtmSupported = groundRatio >= 0.15;

  const slopeDeg: number[][] = Array.from({ length: rows }, () => Array(cols).fill(0));
  const aspectDeg: number[][] = Array.from({ length: rows }, () => Array(cols).fill(0));
  const hillshade: number[][] = Array.from({ length: rows }, () => Array(cols).fill(180));
  const classGrid: number[][] = Array.from({ length: rows }, () => Array(cols).fill(0));

  let slopeSum = 0, maxSlope = 0, flatCount = 0, modCount = 0, steepCount = 0;
  const classCounts = {
    'Flat Ground': 0,
    'Moderate Slope': 0,
    'Steep Terrain': 0,
    'Elevated Canopy / Structures': 0,
  };

  const az = (315 * Math.PI) / 180;
  const alt = (45 * Math.PI) / 180;
  const surf = dtmSupported ? dtm : dem;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const r0 = Math.max(0, r - 1), r1 = Math.min(rows - 1, r + 1);
      const c0 = Math.max(0, c - 1), c1 = Math.min(cols - 1, c + 1);
      const dzdx = (surf[r][c1] - surf[r][c0]) / Math.max((c1 - c0) * resX, 1e-3);
      const dzdy = (surf[r1][c] - surf[r0][c]) / Math.max((r1 - r0) * resY, 1e-3);
      const slRad = Math.atan(Math.hypot(dzdx, dzdy));
      const sl = (slRad * 180) / Math.PI;
      const aspRad = Math.atan2(-dzdy, dzdx);
      const asp = ((aspRad * 180) / Math.PI + 360) % 360;
      const hs = Math.max(
        0,
        Math.min(
          255,
          (Math.sin(alt) * Math.cos(slRad) +
            Math.cos(alt) * Math.sin(slRad) * Math.cos(az - aspRad)) *
            255
        )
      );

      slopeDeg[r][c] = Number(sl.toFixed(2));
      aspectDeg[r][c] = Number(asp.toFixed(1));
      hillshade[r][c] = Number(hs.toFixed(1));
      dem[r][c] = Number(dem[r][c].toFixed(3));
      dsm[r][c] = Number(dsm[r][c].toFixed(3));

      slopeSum += sl;
      if (sl > maxSlope) maxSlope = sl;
      if (sl < 5) flatCount++;
      else if (sl < 20) modCount++;
      else steepCount++;

      const chm = dsm[r][c] - dtm[r][c];
      if (chm >= 1.5) {
        classGrid[r][c] = 3;
        classCounts['Elevated Canopy / Structures']++;
      } else if (sl >= 20) {
        classGrid[r][c] = 2;
        classCounts['Steep Terrain']++;
      } else if (sl >= 5) {
        classGrid[r][c] = 1;
        classCounts['Moderate Slope']++;
      } else {
        classGrid[r][c] = 0;
        classCounts['Flat Ground']++;
      }
    }
  }

  const totalCells = rows * cols;
  return {
    dataset_id: datasetId,
    job_id: newId(),
    dtm_supported: dtmSupported,
    ground_point_ratio: Number(groundRatio.toFixed(4)),
    elevation_stats: {
      min_elevation_m: Number(bbox.min_z.toFixed(3)),
      max_elevation_m: Number(bbox.max_z.toFixed(3)),
      mean_elevation_m: Number(zMean.toFixed(3)),
      std_elevation_m: Number(zStd.toFixed(3)),
      relief_m: Number((bbox.max_z - bbox.min_z).toFixed(3)),
      mean_slope_deg: Number((slopeSum / totalCells).toFixed(2)),
      max_slope_deg: Number(maxSlope.toFixed(2)),
      flat_area_pct: Number(((flatCount / totalCells) * 100).toFixed(1)),
      moderate_slope_pct: Number(((modCount / totalCells) * 100).toFixed(1)),
      steep_area_pct: Number(((steepCount / totalCells) * 100).toFixed(1)),
    },
    terrain_classes: classCounts,
    grid: {
      rows,
      cols,
      resolution_m: Number(((resX + resY) / 2).toFixed(3)),
      min_x: bbox.min_x,
      max_x: bbox.max_x,
      min_y: bbox.min_y,
      max_y: bbox.max_y,
      dem,
      dsm,
      dtm: dtmSupported ? dtm : null,
      slope_deg: slopeDeg,
      aspect_deg: aspectDeg,
      hillshade,
      classification_grid: classGrid,
      contours: [],
    },
    created_at: new Date().toISOString(),
  };
}

export function reconstructMeshServerless(
  datasetId: string,
  cloud: StoredPointCloud,
  method = 'poisson'
): ReconstructionResult {
  const terrain = analyzeTerrainServerless(datasetId, cloud, 40);
  const { rows, cols, dsm, min_x, max_x, min_y, max_y } = terrain.grid;
  const dx = (max_x - min_x) / Math.max(cols - 1, 1);
  const dy = (max_y - min_y) / Math.max(rows - 1, 1);

  const vertices: number[] = [];
  const indices: number[] = [];
  const normals: number[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      vertices.push(
        Number((min_x + c * dx).toFixed(3)),
        Number((min_y + r * dy).toFixed(3)),
        dsm[r][c]
      );
      normals.push(0, 0, 1);
    }
  }

  let surfaceArea = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i00 = r * cols + c;
      const i10 = r * cols + (c + 1);
      const i01 = (r + 1) * cols + c;
      const i11 = (r + 1) * cols + (c + 1);
      indices.push(i00, i10, i11, i00, i11, i01);

      const ax = dx, ay = 0, az = dsm[r][c + 1] - dsm[r][c];
      const bx = 0, by = dy, bz = dsm[r + 1][c] - dsm[r][c];
      const cx = ay * bz - az * by;
      const cy = az * bx - ax * bz;
      const cz = ax * by - ay * bx;
      surfaceArea += Math.hypot(cx, cy, cz);
    }
  }

  const nTotal = Math.floor(cloud.positions.length / 3);
  return {
    dataset_id: datasetId,
    job_id: newId(),
    method,
    vertex_count: Math.floor(vertices.length / 3),
    triangle_count: Math.floor(indices.length / 3),
    surface_area_m2: Number(surfaceArea.toFixed(2)),
    volume_estimate_m3: Number(
      (
        (max_x - min_x) *
        (max_y - min_y) *
        Math.max(terrain.elevation_stats.relief_m * 0.35, 0.1)
      ).toFixed(2)
    ),
    is_watertight: false,
    ground_point_count: Math.round(nTotal * terrain.ground_point_ratio),
    building_footprint_count: Math.round(
      (terrain.terrain_classes['Elevated Canopy / Structures'] || 0) / 12
    ),
    mesh_url: `/api/datasets/${datasetId}/download`,
    preview_vertices: vertices,
    preview_indices: indices,
    preview_normals: normals,
    created_at: new Date().toISOString(),
  };
}

export function computeMeasurementServerless(
  type: MeasurementRecord['measurement_type'],
  points: number[][]
): { value: number; unit: string; is_estimated: boolean } {
  if (type === 'distance') {
    if (points.length < 2) throw new Error('Distance requires at least 2 points.');
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      total += Math.hypot(
        points[i][0] - points[i - 1][0],
        points[i][1] - points[i - 1][1],
        points[i][2] - points[i - 1][2]
      );
    }
    return { value: Number(total.toFixed(4)), unit: 'm', is_estimated: false };
  }
  if (type === 'height') {
    if (points.length < 2) throw new Error('Height requires at least 2 points.');
    const dz = Math.abs(points[points.length - 1][2] - points[0][2]);
    return { value: Number(dz.toFixed(4)), unit: 'm', is_estimated: false };
  }
  if (type === 'coordinate') {
    return { value: Number(points[0][2].toFixed(4)), unit: 'm (Z)', is_estimated: false };
  }
  if (points.length < 3) throw new Error(`${type} requires at least 3 points.`);
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    area += points[i][0] * points[j][1] - points[j][0] * points[i][1];
  }
  area = Math.abs(area) * 0.5;
  if (type === 'area') {
    return { value: Number(area.toFixed(4)), unit: 'm^2', is_estimated: true };
  }
  const zs = points.map((p) => p[2]);
  const zSpan = Math.max(Math.max(...zs) - Math.min(...zs), 0.1);
  if (type === 'volume') {
    return { value: Number((area * zSpan).toFixed(4)), unit: 'm^3', is_estimated: true };
  }
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const vol = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) * zSpan;
  return { value: Number(vol.toFixed(4)), unit: 'm^3 (bbox)', is_estimated: true };
}

export function buildSimplePdfBuffer(lines: string[]): Buffer {
  const safe = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const textOps = lines
    .slice(0, 42)
    .map((l, idx) => `BT /F1 10 Tf 50 ${750 - idx * 16} Td (${safe(l)}) Tj ET`)
    .join('\n');
  const stream = textOps;
  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(stream, 'utf-8')} >> stream\n${stream}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(pdf, 'utf-8'));
    pdf += o + '\n';
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf-8');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf-8');
}

export function buildReportJson(
  ds: Dataset,
  det: ObjectDetectionResult | null,
  ter: TerrainAnalysisResult | null,
  rec: ReconstructionResult | null,
  meas: MeasurementRecord[]
) {
  return {
    generated_at: new Date().toISOString(),
    platform: 'TerraScan AI LiDAR Platform',
    dataset: ds,
    object_detection: det,
    terrain_analysis: ter
      ? {
          dtm_supported: ter.dtm_supported,
          ground_point_ratio: ter.ground_point_ratio,
          elevation_stats: ter.elevation_stats,
          terrain_classes: ter.terrain_classes,
        }
      : null,
    reconstruction: rec
      ? {
          method: rec.method,
          vertex_count: rec.vertex_count,
          triangle_count: rec.triangle_count,
          surface_area_m2: rec.surface_area_m2,
          volume_estimate_m3: rec.volume_estimate_m3,
        }
      : null,
    measurements: meas,
  };
}
