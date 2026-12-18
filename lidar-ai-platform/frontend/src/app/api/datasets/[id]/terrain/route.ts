import { NextRequest, NextResponse } from 'next/server';
import { analyzeTerrainServerless } from '@/lib/server/spatial';
import { getDataset, getTerrain, loadCloud, saveTerrain } from '@/lib/server/store';

export const runtime = 'nodejs';

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  return NextResponse.json(getTerrain(params.id));
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ds = getDataset(params.id);
  const cloud = loadCloud(params.id);
  if (!ds || !cloud) {
    return NextResponse.json({ detail: 'Dataset not found.' }, { status: 404 });
  }
  let gridSize = 48;
  try {
    const body = await req.json();
    if (typeof body?.grid_size === 'number') gridSize = body.grid_size;
  } catch {
    // default
  }
  const result = analyzeTerrainServerless(params.id, cloud, gridSize);
  saveTerrain(params.id, result);
  return NextResponse.json(result);
}
