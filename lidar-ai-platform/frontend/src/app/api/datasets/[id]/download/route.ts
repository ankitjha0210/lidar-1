import { NextRequest, NextResponse } from 'next/server';
import { buildAsciiPly } from '@/lib/server/pointcloud';
import { getDataset, loadCloud } from '@/lib/server/store';

export const runtime = 'nodejs';

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ds = getDataset(params.id);
  const cloud = loadCloud(params.id);
  if (!ds || !cloud) {
    return NextResponse.json({ detail: 'Dataset not found.' }, { status: 404 });
  }

  const plyText = buildAsciiPly(cloud);
  return new NextResponse(plyText, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${ds.name.replace(/\s+/g, '_')}.ply"`,
    },
  });
}
