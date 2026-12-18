import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { computeBoundingBox, generateSampleCloud } from '@/lib/server/pointcloud';
import { saveDataset } from '@/lib/server/store';

export const runtime = 'nodejs';

export async function POST(
  _req: NextRequest,
  { params }: { params: { sampleKey: string } }
) {
  const { sampleKey } = params;
  if (sampleKey !== 'urban_terrain' && sampleKey !== 'forest_canopy') {
    return NextResponse.json({ detail: 'Unknown sample key.' }, { status: 400 });
  }

  const { title, cloud } = generateSampleCloud(sampleKey);
  const bbox = computeBoundingBox(cloud.positions);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const pointCount = Math.floor(cloud.positions.length / 3);

  const ds = saveDataset(
    {
      id,
      name: title,
      original_filename: `${sampleKey}.ply`,
      file_format: 'ply',
      file_size_bytes: pointCount * 24,
      point_count: pointCount,
      has_colors: cloud.colors !== null,
      has_normals: false,
      has_intensity: false,
      has_classification: false,
      bounding_box: bbox,
      source_type: 'sample_benchmark',
      status: 'ready',
      created_at: now,
      updated_at: now,
    },
    cloud
  );

  return NextResponse.json(ds);
}
