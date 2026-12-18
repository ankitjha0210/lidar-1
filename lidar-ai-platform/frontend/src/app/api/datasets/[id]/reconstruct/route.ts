import { NextRequest, NextResponse } from 'next/server';
import { reconstructMeshServerless } from '@/lib/server/spatial';
import {
  getDataset,
  getReconstruction,
  loadCloud,
  saveReconstruction,
} from '@/lib/server/store';

export const runtime = 'nodejs';

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  return NextResponse.json(getReconstruction(params.id));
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
  let method = 'poisson';
  try {
    const body = await req.json();
    if (typeof body?.method === 'string') method = body.method;
  } catch {
    // default
  }
  const result = reconstructMeshServerless(params.id, cloud, method);
  saveReconstruction(params.id, result);
  return NextResponse.json(result);
}
