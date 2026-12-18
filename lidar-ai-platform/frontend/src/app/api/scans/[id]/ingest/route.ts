import { NextRequest, NextResponse } from 'next/server';
import { appendScanPoints, getScan } from '@/lib/server/store';

export const runtime = 'nodejs';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const scan = getScan(params.id);
  if (!scan) return NextResponse.json({ detail: 'Scan session not found.' }, { status: 404 });
  const body = await req.json();
  const pts = Array.isArray(body?.points) ? body.points : [];
  const flat: number[] = [];
  for (const p of pts) {
    if (Array.isArray(p) && p.length >= 3) {
      flat.push(Number(p[0]), Number(p[1]), Number(p[2]));
    }
  }
  if (flat.length === 0) {
    return NextResponse.json({ detail: 'No valid points provided.' }, { status: 400 });
  }
  const updated = appendScanPoints(params.id, flat);
  return NextResponse.json({
    ingested: Math.floor(flat.length / 3),
    total_points: updated?.point_count ?? 0,
    status: updated?.status ?? scan.status,
  });
}
