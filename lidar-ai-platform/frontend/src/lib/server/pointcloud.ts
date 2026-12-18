import { BoundingBox3D } from '@/types/lidar';
import { StoredPointCloud } from './store';

export function computeBoundingBox(positions: number[]): BoundingBox3D {
  const n = Math.floor(positions.length / 3);
  if (n === 0) {
    return {
      min_x: 0,
      min_y: 0,
      min_z: 0,
      max_x: 0,
      max_y: 0,
      max_z: 0,
      size_x: 0,
      size_y: 0,
      size_z: 0,
      center: [0, 0, 0],
    };
  }
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  for (let i = 0; i < n; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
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

export function subsampleCloud(
  cloud: StoredPointCloud,
  maxPoints: number
): StoredPointCloud {
  const total = Math.floor(cloud.positions.length / 3);
  if (total <= maxPoints) return cloud;

  const step = total / maxPoints;
  const positions: number[] = [];
  const colors: number[] | null = cloud.colors ? [] : null;
  const intensities: number[] | null = cloud.intensities ? [] : null;

  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.min(Math.floor(i * step), total - 1);
    positions.push(
      cloud.positions[idx * 3],
      cloud.positions[idx * 3 + 1],
      cloud.positions[idx * 3 + 2]
    );
    if (colors && cloud.colors) {
      colors.push(
        cloud.colors[idx * 3],
        cloud.colors[idx * 3 + 1],
        cloud.colors[idx * 3 + 2]
      );
    }
    if (intensities && cloud.intensities) {
      intensities.push(cloud.intensities[idx]);
    }
  }

  return { positions, colors, intensities };
}

export function parsePointCloudBuffer(
  filename: string,
  buffer: Buffer
): StoredPointCloud {
  const ext = filename.slice(filename.lastIndexOf('.')).toLowerCase();

  if (ext === '.xyz') {
    const text = buffer.toString('utf-8');
    const positions: number[] = [];
    const colors: number[] = [];
    let hasColors = false;

    for (const rawLine of text.split(/\r?\n/)) {
      const s = rawLine.trim();
      if (!s || s.startsWith('#') || s.startsWith('//')) continue;
      const parts = s.replace(/,/g, ' ').split(/\s+/);
      if (parts.length < 3) continue;
      const x = Number(parts[0]);
      const y = Number(parts[1]);
      const z = Number(parts[2]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        if (positions.length === 0) continue; // header
        throw new Error(`Invalid numeric row in XYZ file: ${s.slice(0, 60)}`);
      }
      positions.push(x, y, z);
      if (parts.length >= 6) {
        const r = Number(parts[3]);
        const g = Number(parts[4]);
        const b = Number(parts[5]);
        if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
          hasColors = true;
          const scale = r > 1 || g > 1 || b > 1 ? 255 : 1;
          colors.push(r / scale, g / scale, b / scale);
        }
      }
    }
    if (positions.length === 0) {
      throw new Error('XYZ file contains no parseable 3D coordinates.');
    }
    return {
      positions,
      colors: hasColors && colors.length === positions.length ? colors : null,
      intensities: null,
    };
  }

  if (ext === '.ply') {
    const headerEnd = buffer.indexOf('end_header');
    if (headerEnd === -1) {
      throw new Error('Invalid PLY file: missing end_header.');
    }
    const headerText = buffer.slice(0, headerEnd).toString('utf-8');
    const isBinaryLE = headerText.includes('format binary_little_endian');
    const isAscii = headerText.includes('format ascii');
    if (!isAscii && !isBinaryLE) {
      throw new Error('Unsupported PLY encoding (use ASCII or binary_little_endian).');
    }

    let vertexCount = 0;
    const props: Array<{ name: string; type: string }> = [];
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
        if (p.length >= 3 && p[1] !== 'list') {
          props.push({ type: p[1], name: p[2] });
        }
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

    const positions: number[] = [];
    const colors: number[] = [];
    const hasColors = rIdx !== -1 && gIdx !== -1 && bIdx !== -1;

    let offset = headerEnd + 'end_header'.length;
    while (offset < buffer.length && (buffer[offset] === 10 || buffer[offset] === 13)) {
      offset++;
    }

    if (isAscii) {
      const body = buffer.slice(offset).toString('utf-8').split(/\r?\n/);
      for (let i = 0; i < Math.min(vertexCount, body.length); i++) {
        const parts = body[i].trim().split(/\s+/);
        if (parts.length < 3) continue;
        const x = Number(parts[xIdx]);
        const y = Number(parts[yIdx]);
        const z = Number(parts[zIdx]);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
        positions.push(x, y, z);
        if (hasColors) {
          const r = Number(parts[rIdx]);
          const g = Number(parts[gIdx]);
          const b = Number(parts[bIdx]);
          const scale = r > 1 || g > 1 || b > 1 ? 255 : 1;
          colors.push(r / scale, g / scale, b / scale);
        }
      }
    } else {
      const typeSize = (t: string): number => {
        if (t === 'double' || t === 'float64') return 8;
        if (t === 'float' || t === 'float32' || t === 'int' || t === 'int32' || t === 'uint' || t === 'uint32') return 4;
        if (t === 'short' || t === 'int16' || t === 'ushort' || t === 'uint16') return 2;
        return 1;
      };
      const readVal = (off: number, t: string): number => {
        if (t === 'double' || t === 'float64') return buffer.readDoubleLE(off);
        if (t === 'float' || t === 'float32') return buffer.readFloatLE(off);
        if (t === 'int' || t === 'int32') return buffer.readInt32LE(off);
        if (t === 'uint' || t === 'uint32') return buffer.readUInt32LE(off);
        if (t === 'short' || t === 'int16') return buffer.readInt16LE(off);
        if (t === 'ushort' || t === 'uint16') return buffer.readUInt16LE(off);
        if (t === 'char' || t === 'int8') return buffer.readInt8(off);
        return buffer.readUInt8(off);
      };
      const propOffsets: number[] = [];
      let stride = 0;
      for (const p of props) {
        propOffsets.push(stride);
        stride += typeSize(p.type);
      }
      for (let i = 0; i < vertexCount && offset + stride <= buffer.length; i++) {
        const base = offset + i * stride;
        const x = readVal(base + propOffsets[xIdx], props[xIdx].type);
        const y = readVal(base + propOffsets[yIdx], props[yIdx].type);
        const z = readVal(base + propOffsets[zIdx], props[zIdx].type);
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
          positions.push(x, y, z);
          if (hasColors) {
            const r = readVal(base + propOffsets[rIdx], props[rIdx].type);
            const g = readVal(base + propOffsets[gIdx], props[gIdx].type);
            const b = readVal(base + propOffsets[bIdx], props[bIdx].type);
            const scale = r > 1 || g > 1 || b > 1 ? 255 : 1;
            colors.push(r / scale, g / scale, b / scale);
          }
        }
      }
    }

    if (positions.length === 0) {
      throw new Error('PLY contains no valid vertices.');
    }
    return { positions, colors: hasColors ? colors : null, intensities: null };
  }

  if (ext === '.pcd') {
    const text = buffer.toString('utf-8');
    const dataIdx = text.indexOf('DATA ascii');
    if (dataIdx === -1) {
      throw new Error('Only ASCII PCD files are supported in Vercel serverless mode (connect Python backend for binary PCD).');
    }
    const afterData = text.slice(dataIdx).split(/\r?\n/).slice(1);
    const positions: number[] = [];
    for (const line of afterData) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 3) continue;
      const x = Number(parts[0]);
      const y = Number(parts[1]);
      const z = Number(parts[2]);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        positions.push(x, y, z);
      }
    }
    if (positions.length === 0) throw new Error('PCD file contains no valid points.');
    return { positions, colors: null, intensities: null };
  }

  if (ext === '.las') {
    if (buffer.length < 227 || buffer.slice(0, 4).toString('ascii') !== 'LASF') {
      throw new Error('Invalid LAS file header.');
    }
    const offsetToPoints = buffer.readUInt32LE(96);
    const recordLength = buffer.readUInt16LE(105);
    let numPoints = buffer.readUInt32LE(107);
    if (numPoints === 0 && buffer.length >= 255) {
      numPoints = Number(buffer.readBigUInt64LE(247));
    }
    if (numPoints === 0 && recordLength > 0 && buffer.length > offsetToPoints) {
      numPoints = Math.floor((buffer.length - offsetToPoints) / recordLength);
    }
    const xScale = buffer.readDoubleLE(131);
    const yScale = buffer.readDoubleLE(139);
    const zScale = buffer.readDoubleLE(147);
    const xOffset = buffer.readDoubleLE(155);
    const yOffset = buffer.readDoubleLE(163);
    const zOffset = buffer.readDoubleLE(171);

    const positions: number[] = [];
    const cap = Math.min(numPoints, 250000);
    for (let i = 0; i < cap; i++) {
      const off = offsetToPoints + i * recordLength;
      if (off + 12 > buffer.length) break;
      const ix = buffer.readInt32LE(off);
      const iy = buffer.readInt32LE(off + 4);
      const iz = buffer.readInt32LE(off + 8);
      positions.push(
        ix * xScale + xOffset,
        iy * yScale + yOffset,
        iz * zScale + zOffset
      );
    }
    if (positions.length === 0) throw new Error('LAS file contains no readable points.');
    return { positions, colors: null, intensities: null };
  }

  throw new Error(
    `Format '${ext}' requires the Python Open3D/laspy backend. Connect a Render/Railway backend in Settings or upload .PLY, .LAS, .XYZ, or ASCII .PCD.`
  );
}

export function buildAsciiPly(cloud: StoredPointCloud): string {
  const n = Math.floor(cloud.positions.length / 3);
  const lines = [
    'ply',
    'format ascii 1.0',
    `element vertex ${n}`,
    'property float x',
    'property float y',
    'property float z',
  ];
  if (cloud.colors) {
    lines.push('property uchar red', 'property uchar green', 'property uchar blue');
  }
  lines.push('end_header');
  for (let i = 0; i < n; i++) {
    const x = cloud.positions[i * 3].toFixed(4);
    const y = cloud.positions[i * 3 + 1].toFixed(4);
    const z = cloud.positions[i * 3 + 2].toFixed(4);
    if (cloud.colors) {
      const r = Math.round(Math.max(0, Math.min(1, cloud.colors[i * 3])) * 255);
      const g = Math.round(Math.max(0, Math.min(1, cloud.colors[i * 3 + 1])) * 255);
      const b = Math.round(Math.max(0, Math.min(1, cloud.colors[i * 3 + 2])) * 255);
      lines.push(`${x} ${y} ${z} ${r} ${g} ${b}`);
    } else {
      lines.push(`${x} ${y} ${z}`);
    }
  }
  return lines.join('\n');
}

export function generateSampleCloud(sampleKey: string): {
  title: string;
  cloud: StoredPointCloud;
} {
  let seed = 2026;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const uniform = (a: number, b: number) => a + (b - a) * rand();

  const positions: number[] = [];
  const colors: number[] = [];

  const pushPt = (x: number, y: number, z: number, r: number, g: number, b: number) => {
    positions.push(Number(x.toFixed(3)), Number(y.toFixed(3)), Number(z.toFixed(3)));
    colors.push(Number(r.toFixed(3)), Number(g.toFixed(3)), Number(b.toFixed(3)));
  };

  const addBox = (
    cx: number,
    cy: number,
    z0: number,
    sx: number,
    sy: number,
    sz: number,
    nPts: number,
    col: [number, number, number]
  ) => {
    const nRoof = Math.floor(nPts * 0.45);
    for (let i = 0; i < nRoof; i++) {
      pushPt(
        uniform(cx - sx / 2, cx + sx / 2),
        uniform(cy - sy / 2, cy + sy / 2),
        z0 + sz + (rand() - 0.5) * 0.05,
        col[0],
        col[1],
        col[2]
      );
    }
    for (let i = nRoof; i < nPts; i++) {
      const side = Math.floor(rand() * 4);
      let wx = cx;
      let wy = cy;
      if (side === 0) {
        wx = cx - sx / 2;
        wy = uniform(cy - sy / 2, cy + sy / 2);
      } else if (side === 1) {
        wx = cx + sx / 2;
        wy = uniform(cy - sy / 2, cy + sy / 2);
      } else if (side === 2) {
        wx = uniform(cx - sx / 2, cx + sx / 2);
        wy = cy - sy / 2;
      } else {
        wx = uniform(cx - sx / 2, cx + sx / 2);
        wy = cy + sy / 2;
      }
      pushPt(wx, wy, uniform(z0, z0 + sz), col[0] * 0.88, col[1] * 0.88, col[2] * 0.88);
    }
  };

  const addTree = (
    cx: number,
    cy: number,
    z0: number,
    h: number,
    r: number,
    nPts: number
  ) => {
    const nTrunk = Math.floor(nPts * 0.18);
    for (let i = 0; i < nTrunk; i++) {
      const th = rand() * Math.PI * 2;
      const rad = uniform(0.15, 0.35);
      pushPt(
        cx + rad * Math.cos(th),
        cy + rad * Math.sin(th),
        uniform(z0, z0 + h * 0.45),
        0.42,
        0.28,
        0.16
      );
    }
    for (let i = nTrunk; i < nPts; i++) {
      const phi = rand() * Math.PI;
      const th = rand() * Math.PI * 2;
      const rad = r * Math.cbrt(uniform(0.35, 1.0));
      pushPt(
        cx + rad * Math.sin(phi) * Math.cos(th),
        cy + rad * Math.sin(phi) * Math.sin(th),
        z0 + h * 0.68 + rad * 0.8 * Math.cos(phi),
        0.16,
        0.56,
        0.24
      );
    }
  };

  const addPole = (cx: number, cy: number, z0: number, h: number, nPts: number) => {
    for (let i = 0; i < nPts; i++) {
      const th = rand() * Math.PI * 2;
      const rad = uniform(0.08, 0.14);
      pushPt(cx + rad * Math.cos(th), cy + rad * Math.sin(th), uniform(z0, z0 + h), 0.75, 0.78, 0.82);
    }
  };

  if (sampleKey === 'forest_canopy') {
    for (let i = 0; i < 16000; i++) {
      const gx = uniform(-35, 35);
      const gy = uniform(-35, 35);
      const gz = 1.8 * Math.sin(gx * 0.08) + 1.2 * Math.cos(gy * 0.07) + 0.04 * gx + (rand() - 0.5) * 0.12;
      pushPt(gx, gy, gz, 0.38, 0.34, 0.22);
    }
    const trees = [
      [-20, -18, 11.5, 3.8], [-12, -8, 13.0, 4.2], [-24, 6, 9.5, 3.2],
      [-5, 15, 14.0, 4.5], [8, -20, 10.5, 3.5], [14, -4, 12.5, 4.0],
      [22, 12, 11.0, 3.6], [4, 4, 15.0, 4.6], [-15, 22, 10.0, 3.1],
    ];
    for (const [tx, ty, h, r] of trees) {
      const zb = 1.8 * Math.sin(tx * 0.08) + 1.2 * Math.cos(ty * 0.07) + 0.04 * tx;
      addTree(tx, ty, zb, h, r, 1100);
    }
    return {
      title: 'Alpine Forest Canopy Survey (Sample)',
      cloud: { positions, colors, intensities: null },
    };
  }

  for (let i = 0; i < 18000; i++) {
    const gx = uniform(-40, 40);
    const gy = uniform(-40, 40);
    const isRoad = Math.abs(gy) < 5.0;
    const gz = isRoad
      ? (rand() - 0.5) * 0.04
      : 0.35 * Math.sin(gx * 0.07) + 0.03 * Math.max(Math.abs(gy) - 5.0, 0) + (rand() - 0.5) * 0.08;
    if (isRoad) pushPt(gx, gy, gz, 0.25, 0.27, 0.3);
    else pushPt(gx, gy, gz, 0.36, 0.44, 0.28);
  }

  addBox(-18, 16, 0.3, 12, 9, 10.5, 2600, [0.76, 0.72, 0.66]);
  addBox(16, 18, 0.3, 14, 11, 14.0, 3200, [0.68, 0.73, 0.78]);
  addBox(-16, -18, 0.3, 10, 8, 7.5, 2000, [0.8, 0.74, 0.68]);
  addBox(18, -16, 0.3, 9, 9, 9.0, 2000, [0.7, 0.75, 0.72]);

  addBox(-8, -1.8, 0.02, 4.4, 1.9, 1.55, 650, [0.22, 0.52, 0.85]);
  addBox(10.5, 2.0, 0.02, 4.8, 2.0, 1.75, 650, [0.85, 0.28, 0.25]);
  addBox(2.0, -2.1, 0.02, 6.2, 2.3, 2.6, 800, [0.88, 0.68, 0.2]);

  for (const [px, py] of [[-22, 5.5], [0, 5.5], [22, 5.5], [-12, -5.5], [14, -5.5]]) {
    addPole(px, py, 0.05, 6.8, 180);
  }
  for (const [tx, ty] of [[-4, 12], [4, 12], [-4, -12], [6, -13], [-28, 10], [28, -10]]) {
    addTree(tx, ty, 0.25, 8.5, 2.8, 900);
  }
  for (const [hx, hy] of [[-13, 6.2], [7.5, -6.1]]) {
    addBox(hx, hy, 0.05, 0.55, 0.55, 1.75, 160, [0.92, 0.6, 0.45]);
  }

  return {
    title: 'Urban Corridor & Terrain Survey (Sample)',
    cloud: { positions, colors, intensities: null },
  };
}
