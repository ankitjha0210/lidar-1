import { NextRequest, NextResponse } from 'next/server';
import { buildReportJson, buildSimplePdfBuffer } from '@/lib/server/spatial';
import {
  getDataset,
  getDetection,
  getReconstruction,
  getTerrain,
  listMeasurements,
} from '@/lib/server/store';

export const runtime = 'nodejs';

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string; format: string } }
) {
  const ds = getDataset(params.id);
  if (!ds) return NextResponse.json({ detail: 'Dataset not found.' }, { status: 404 });

  const det = getDetection(params.id);
  const ter = getTerrain(params.id);
  const rec = getReconstruction(params.id);
  const meas = listMeasurements(params.id);
  const payload = buildReportJson(ds, det, ter, rec, meas);

  const fmt = params.format.toLowerCase();
  if (fmt === 'json') {
    return NextResponse.json(payload);
  }

  if (fmt === 'csv') {
    const rows = [
      'Section,Key / Category,Value,Unit / Confidence,Estimated,Details',
      `Dataset,Name,"${ds.name}",,False,"${ds.original_filename}"`,
      `Dataset,Point Count,${ds.point_count},points,False,${ds.file_format}`,
    ];
    if (ter) {
      for (const [k, v] of Object.entries(ter.elevation_stats)) {
        rows.push(`Terrain,${k},${v},,False,`);
      }
    }
    if (det) {
      for (const o of det.objects) {
        rows.push(
          `Object Detection,"${o.category}","(${o.center.join(', ')})",conf=${o.confidence},${o.is_estimated},pts=${o.point_count}`
        );
      }
    }
    for (const m of meas) {
      rows.push(`Measurement,"${m.label}",${m.value},${m.unit},${m.is_estimated},"${m.notes}"`);
    }

    return new NextResponse(rows.join('\n'), {
      headers: {
        'Content-Type': 'text/csv',
        'Content-Disposition': `attachment; filename="${ds.name.replace(/\s+/g, '_')}_report.csv"`,
      },
    });
  }

  if (fmt === 'pdf') {
    const lines = [
      'TerraScan AI - LiDAR Engineering Analysis Report',
      `Generated: ${payload.generated_at}`,
      `Dataset: ${ds.name} (${ds.file_format.toUpperCase()})`,
      `Point Count: ${ds.point_count.toLocaleString()} points`,
      ds.bounding_box
        ? `Bounding Extent: ${ds.bounding_box.size_x.toFixed(2)}m x ${ds.bounding_box.size_y.toFixed(2)}m x ${ds.bounding_box.size_z.toFixed(2)}m`
        : 'Bounding Extent: N/A',
      '',
      ter
        ? `Terrain Relief: ${ter.elevation_stats.relief_m} m | Mean Slope: ${ter.elevation_stats.mean_slope_deg} deg | DTM: ${ter.dtm_supported}`
        : 'Terrain Analysis: Not run yet',
      det
        ? `Detected Objects: ${det.total_objects} clusters`
        : 'Object Detection: Not run yet',
      rec
        ? `3D Reconstruction: ${rec.method} | ${rec.triangle_count} triangles | Area: ${rec.surface_area_m2} m2`
        : '3D Reconstruction: Not run yet',
      `Saved Measurements: ${meas.length}`,
      ...meas.slice(0, 12).map((m) => ` - ${m.label}: ${m.value} ${m.unit}`),
    ];
    const pdfBuf = buildSimplePdfBuffer(lines);
    return new NextResponse(new Uint8Array(pdfBuf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${ds.name.replace(/\s+/g, '_')}_report.pdf"`,
      },
    });
  }

  return NextResponse.json({ detail: 'Unsupported report format.' }, { status: 400 });
}
