import { NextRequest, NextResponse } from 'next/server';
import { deleteDataset, getDataset, renameDataset } from '@/lib/server/store';

export const runtime = 'nodejs';

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ds = getDataset(params.id);
  if (!ds) return NextResponse.json({ detail: 'Dataset not found.' }, { status: 404 });
  return NextResponse.json(ds);
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const body = await req.json();
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name) return NextResponse.json({ detail: 'Invalid name.' }, { status: 400 });
  const updated = renameDataset(params.id, name);
  if (!updated) return NextResponse.json({ detail: 'Dataset not found.' }, { status: 404 });
  return NextResponse.json(updated);
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ok = deleteDataset(params.id);
  if (!ok) return NextResponse.json({ detail: 'Dataset not found.' }, { status: 404 });
  return NextResponse.json({ deleted: true, id: params.id });
}
