import { NextRequest, NextResponse } from 'next/server';
import { computeBoundingBox, subsampleCloud } from '@/lib/server/pointcloud';
import { getDataset, loadCloud } from '@/lib/server/store';

export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ds = getDataset(params.id);
  const cloud = loadCloud(params.id);
  if (!ds || !cloud) {
    return NextResponse.json({ detail: 'Dataset not found.' }, { status: 404 });
  }

  const maxPointsParam = Number(req.nextUrl.searchParams.get('max_points') || '150000');
  const maxPoints = Math.max(1000, Math.min(maxPointsParam, 500000));
  const sub = subsampleCloud(cloud, maxPoints);
  const totalPoints = Math.floor(cloud.positions.length / 3);
  const sampledPoints = Math.floor(sub.positions.length / 3);

  return NextResponse.json({
    dataset_id: ds.id,
    total_points: totalPoints,
    sampled_points: sampledPoints,
    positions: sub.positions,
    colors: sub.colors,
    intensities: sub.intensities,
    bounding_box: ds.bounding_box || computeBoundingBox(cloud.positions),
  });
}
