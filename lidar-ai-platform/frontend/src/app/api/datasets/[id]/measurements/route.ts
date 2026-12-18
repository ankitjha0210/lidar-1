import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { computeMeasurementServerless } from '@/lib/server/spatial';
import { addMeasurement, getDataset, listMeasurements } from '@/lib/server/store';
import { MeasurementRecord } from '@/types/lidar';

export const runtime = 'nodejs';

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  return NextResponse.json(listMeasurements(params.id));
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ds = getDataset(params.id);
  if (!ds) return NextResponse.json({ detail: 'Dataset not found.' }, { status: 404 });

  try {
    const body = await req.json();
    const type = body.measurement_type as MeasurementRecord['measurement_type'];
    const points = body.points as Array<[number, number, number]>;
    const { value, unit, is_estimated } = computeMeasurementServerless(type, points);

    const record = addMeasurement(params.id, {
      id: crypto.randomUUID(),
      dataset_id: params.id,
      measurement_type: type,
      label: String(body.label || `${type} measurement`).trim(),
      value,
      unit,
      is_estimated,
      points,
      notes: String(body.notes || ''),
      created_at: new Date().toISOString(),
    });
    return NextResponse.json(record);
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : 'Invalid measurement.' },
      { status: 400 }
    );
  }
}
