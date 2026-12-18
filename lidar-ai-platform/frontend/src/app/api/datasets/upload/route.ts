import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { computeBoundingBox, parsePointCloudBuffer } from '@/lib/server/pointcloud';
import { saveDataset } from '@/lib/server/store';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const customName = (formData.get('name') as string | null) || '';

    if (!file) {
      return NextResponse.json({ detail: 'Missing file.' }, { status: 400 });
    }

    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    const allowed = ['.ply', '.las', '.laz', '.xyz', '.pcd', '.e57'];
    if (!allowed.includes(ext)) {
      return NextResponse.json(
        { detail: `Unsupported format '${ext}'. Supported: ${allowed.join(', ')}` },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.length === 0) {
      return NextResponse.json({ detail: 'Uploaded file is empty.' }, { status: 400 });
    }

    const cloud = parsePointCloudBuffer(file.name, buffer);
    const bbox = computeBoundingBox(cloud.positions);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const stem = file.name.replace(/\.[^/.]+$/, '').slice(0, 80) || 'lidar_dataset';

    const ds = saveDataset(
      {
        id,
        name: customName.trim() || stem,
        original_filename: file.name,
        file_format: ext.replace('.', ''),
        file_size_bytes: buffer.length,
        point_count: Math.floor(cloud.positions.length / 3),
        has_colors: cloud.colors !== null,
        has_normals: false,
        has_intensity: cloud.intensities !== null,
        has_classification: false,
        bounding_box: bbox,
        source_type: 'upload',
        status: 'ready',
        created_at: now,
        updated_at: now,
      },
      cloud
    );

    return NextResponse.json(ds);
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : 'Upload failed.' },
      { status: 422 }
    );
  }
}
