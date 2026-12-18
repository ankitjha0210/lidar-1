import { NextRequest, NextResponse } from 'next/server';
import { getScan, saveScan } from '@/lib/server/store';
import { ScanSession } from '@/types/lidar';

export const runtime = 'nodejs';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const scan = getScan(params.id);
  if (!scan) return NextResponse.json({ detail: 'Scan session not found.' }, { status: 404 });
  const body = await req.json();
  const actionMap: Record<string, ScanSession['status']> = {
    start: 'scanning',
    pause: 'paused',
    resume: 'scanning',
    stop: 'stopped',
  };
  const nextStatus = actionMap[String(body.action)];
  if (!nextStatus) {
    return NextResponse.json({ detail: 'Invalid action.' }, { status: 400 });
  }
  scan.status = nextStatus;
  scan.updated_at = new Date().toISOString();
  saveScan(scan);
  return NextResponse.json(scan);
}
