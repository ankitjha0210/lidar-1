import { NextRequest, NextResponse } from 'next/server';
import { removeMeasurement } from '@/lib/server/store';

export const runtime = 'nodejs';

export async function DELETE(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ok = removeMeasurement(params.id);
  if (!ok) return NextResponse.json({ detail: 'Measurement not found.' }, { status: 404 });
  return NextResponse.json({ deleted: true });
}
