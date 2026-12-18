import { NextRequest, NextResponse } from 'next/server';
import { detectObjectsServerless } from '@/lib/server/spatial';
import { getDataset, getDetection, loadCloud, saveDetection } from '@/lib/server/store';

export const runtime = 'nodejs';

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ds = getDataset(params.id);
  if (!ds) return NextResponse.json({ detail: 'Dataset not found.' }, { status: 404 });
  return NextResponse.json(getDetection(params.id));
}

export async function POST(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ds = getDataset(params.id);
  const cloud = loadCloud(params.id);
  if (!ds || !cloud) {
    return NextResponse.json({ detail: 'Dataset not found.' }, { status: 404 });
  }
  const result = detectObjectsServerless(params.id, cloud);
  saveDetection(params.id, result);
  return NextResponse.json(result);
}
