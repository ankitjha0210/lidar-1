import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { computeBoundingBox } from '@/lib/server/pointcloud';
import { getScan, getScanPoints, saveDataset, saveScan } from '@/lib/server/store';

export const runtime = 'nodejs';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const scan = getScan(params.id);
  if (!scan) return NextResponse.json({ detail: 'Scan session not found.' }, { status: 404 });
  const pts = getScanPoints(params.id);
  if (pts.length === 0) {
    return NextResponse.json(
      { detail: 'No LiDAR points have been streamed into this scan session yet.' },
      { status: 400 }
    );
  }
  let name = scan.session_name;
  try {
    const body = await req.json();
    if (typeof body?.name === 'string' && body.name.trim()) name = body.name.trim();
  } catch {
    // default
  }

  const dsId = crypto.randomUUID();
  const now = new Date().toISOString();
  const pointCount = Math.floor(pts.length / 3);
  const ds = saveDataset(
    {
      id: dsId,
      name,
      original_filename: `${name.replace(/\s+/g, '_')}.ply`,
      file_format: 'ply',
      file_size_bytes: pointCount * 16,
      point_count: pointCount,
      has_colors: false,
      has_normals: false,
      has_intensity: false,
      has_classification: false,
      bounding_box: computeBoundingBox(pts),
      source_type: `live_scan:${scan.integration_pathway}`,
      status: 'ready',
      created_at: now,
      updated_at: now,
    },
    { positions: pts, colors: null, intensities: null }
  );

  scan.status = 'stopped';
  scan.dataset_id = dsId;
  scan.updated_at = now;
  saveScan(scan);
  return NextResponse.json(ds);
}
