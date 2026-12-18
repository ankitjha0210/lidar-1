import { NextResponse } from 'next/server';
import { listDatasets } from '@/lib/server/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    app: 'TerraScan AI Vercel Serverless Engine',
    database: 'vercel-tmp-json',
    open3d_available: false,
    torch_available: false,
    laspy_available: true,
    dataset_count: listDatasets().length,
  });
}
