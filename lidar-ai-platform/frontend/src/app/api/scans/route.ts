import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { listScans, saveScan } from '@/lib/server/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(listScans());
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const now = new Date().toISOString();
  const scan = saveScan({
    id: crypto.randomUUID(),
    session_name: String(body.session_name || 'Live LiDAR Scan').trim(),
    sensor_type: String(body.sensor_type || 'External Sensor').trim(),
    integration_pathway: String(body.integration_pathway || 'external_hardware_sdk').trim(),
    status: 'idle',
    point_count: 0,
    duration_seconds: 0,
    dataset_id: null,
    created_at: now,
    updated_at: now,
  });
  return NextResponse.json(scan);
}
