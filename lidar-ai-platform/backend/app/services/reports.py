from __future__ import annotations

import csv
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def build_report_payload(
    dataset: Any,
    objects: List[Any],
    terrain: Optional[Any],
    reconstruction: Optional[Any],
    measurements: List[Any],
) -> Dict[str, Any]:
    category_counts: Dict[str, int] = {}
    for o in objects:
        category_counts[o.category] = category_counts.get(o.category, 0) + 1

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "platform": "TerraScan AI LiDAR Platform",
        "dataset": {
            "id": dataset.id,
            "name": dataset.name,
            "original_filename": dataset.original_filename,
            "file_format": dataset.file_format,
            "file_size_bytes": dataset.file_size_bytes,
            "point_count": dataset.point_count,
            "bounding_box": dataset.bounding_box,
            "source_type": dataset.source_type,
            "created_at": dataset.created_at.isoformat() if dataset.created_at else None,
        },
        "object_detection": {
            "total_objects": len(objects),
            "category_counts": category_counts,
            "objects": [
                {
                    "category": o.category,
                    "method": o.classification_method,
                    "is_estimated": o.is_estimated,
                    "confidence": o.confidence,
                    "center": o.center,
                    "dimensions": o.dimensions,
                    "point_count": o.point_count,
                    "note": o.label_note,
                }
                for o in objects
            ],
        },
        "terrain_analysis": (
            {
                "dtm_supported": terrain.dtm_supported,
                "ground_point_ratio": terrain.ground_point_ratio,
                "elevation_stats": terrain.elevation_stats,
                "terrain_classes": terrain.terrain_classes,
            }
            if terrain
            else None
        ),
        "reconstruction": (
            {
                "method": reconstruction.method,
                "vertex_count": reconstruction.vertex_count,
                "triangle_count": reconstruction.triangle_count,
                "surface_area_m2": reconstruction.surface_area_m2,
                "volume_estimate_m3": reconstruction.volume_estimate_m3,
                "is_watertight": reconstruction.is_watertight,
                "ground_point_count": reconstruction.ground_point_count,
                "building_footprint_count": reconstruction.building_footprint_count,
            }
            if reconstruction
            else None
        ),
        "measurements": [
            {
                "label": m.label,
                "type": m.measurement_type,
                "value": m.value,
                "unit": m.unit,
                "is_estimated": m.is_estimated,
                "points": m.points,
                "notes": m.notes,
            }
            for m in measurements
        ],
    }


def export_report_json(payload: Dict[str, Any], out_path: Path) -> None:
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)


def export_report_csv(payload: Dict[str, Any], out_path: Path) -> None:
    with open(out_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["Section", "Key / Category", "Value", "Unit / Confidence", "Estimated", "Details"])

        ds = payload["dataset"]
        writer.writerow(["Dataset", "Name", ds["name"], "", "False", ds["original_filename"]])
        writer.writerow(["Dataset", "Point Count", ds["point_count"], "points", "False", ds["file_format"]])
        if ds.get("bounding_box"):
            bb = ds["bounding_box"]
            writer.writerow(
                ["Dataset", "Extent XYZ", f"{bb['size_x']:.2f} x {bb['size_y']:.2f} x {bb['size_z']:.2f}", "m", "False", ""]
            )

        ter = payload.get("terrain_analysis")
        if ter:
            for k, v in ter["elevation_stats"].items():
                writer.writerow(["Terrain", k, v, "", "False", ""])

        for obj in payload["object_detection"]["objects"]:
            writer.writerow([
                "Object Detection",
                obj["category"],
                f"({obj['center'][0]}, {obj['center'][1]}, {obj['center'][2]})",
                f"conf={obj['confidence']}",
                str(obj["is_estimated"]),
                f"dims={obj['dimensions']} pts={obj['point_count']}",
            ])

        rec = payload.get("reconstruction")
        if rec:
            writer.writerow(["Reconstruction", "Method", rec["method"], "", "False", f"verts={rec['vertex_count']} tris={rec['triangle_count']}"])
            writer.writerow(["Reconstruction", "Surface Area", rec["surface_area_m2"], "m^2", "False", ""])
            if rec["volume_estimate_m3"] is not None:
                writer.writerow(["Reconstruction", "Volume Estimate", rec["volume_estimate_m3"], "m^3", str(not rec["is_watertight"]), ""])

        for m in payload["measurements"]:
            writer.writerow([
                "Measurement",
                m["label"],
                m["value"],
                m["unit"],
                str(m["is_estimated"]),
                m["notes"],
            ])


def export_report_pdf(payload: Dict[str, Any], out_path: Path) -> None:
    doc = SimpleDocTemplate(str(out_path), pagesize=letter)
    styles = getSampleStyleSheet()
    story = []

    ds = payload["dataset"]
    story.append(Paragraph("TerraScan AI — LiDAR Engineering Analysis Report", styles["Title"]))
    story.append(Paragraph(f"Generated: {payload['generated_at']}", styles["Normal"]))
    story.append(Spacer(1, 12))

    # Dataset Info Table
    story.append(Paragraph("1. Dataset Summary", styles["Heading2"]))
    bb = ds.get("bounding_box") or {}
    ds_rows = [
        ["Dataset Name", ds["name"]],
        ["Original Filename", ds["original_filename"]],
        ["Format / Size", f"{ds['file_format'].upper()} / {ds['file_size_bytes']:,} bytes"],
        ["Point Count", f"{ds['point_count']:,}"],
        [
            "Bounding Extent",
            f"{bb.get('size_x', 0):.2f}m x {bb.get('size_y', 0):.2f}m x {bb.get('size_z', 0):.2f}m"
            if bb
            else "N/A",
        ],
    ]
    t_ds = Table(ds_rows, colWidths=[160, 340])
    t_ds.setStyle(
        TableStyle([
            ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#e2e8f0")),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
            ("FONTSIZE", (0, 0), (-1, -1), 9),
            ("PADDING", (0, 0), (-1, -1), 5),
        ])
    )
    story.append(t_ds)
    story.append(Spacer(1, 14))

    # Terrain Stats
    story.append(Paragraph("2. Terrain Analysis", styles["Heading2"]))
    ter = payload.get("terrain_analysis")
    if ter:
        es = ter["elevation_stats"]
        ter_rows = [
            ["Metric", "Value"],
            ["Min / Max Elevation", f"{es['min_elevation_m']} m / {es['max_elevation_m']} m"],
            ["Mean Elevation (Std)", f"{es['mean_elevation_m']} m (±{es['std_elevation_m']} m)"],
            ["Total Relief", f"{es['relief_m']} m"],
            ["Mean / Max Slope", f"{es['mean_slope_deg']}° / {es['max_slope_deg']}°"],
            ["DTM Supported", "Yes" if ter["dtm_supported"] else "No (DSM/DEM only)"],
        ]
        t_ter = Table(ter_rows, colWidths=[200, 300])
        t_ter.setStyle(
            TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("PADDING", (0, 0), (-1, -1), 5),
            ])
        )
        story.append(t_ter)
    else:
        story.append(Paragraph("Terrain analysis has not been executed for this dataset.", styles["Normal"]))
    story.append(Spacer(1, 14))

    # Object Detection
    story.append(Paragraph("3. AI Object Detection Summary", styles["Heading2"]))
    objs = payload["object_detection"]["objects"]
    if objs:
        obj_rows = [["Category", "Confidence", "Method", "Dimensions (m)", "Points"]]
        for o in objs[:25]:
            dims = o["dimensions"]
            obj_rows.append([
                f"{o['category']}{' *' if o['is_estimated'] else ''}",
                f"{o['confidence']:.2f}",
                o["method"],
                f"{dims[0]:.1f} x {dims[1]:.1f} x {dims[2]:.1f}",
                str(o["point_count"]),
            ])
        t_obj = Table(obj_rows, colWidths=[110, 70, 120, 130, 70])
        t_obj.setStyle(
            TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("PADDING", (0, 0), (-1, -1), 4),
            ])
        )
        story.append(t_obj)
        story.append(Paragraph("* Estimated classification based on 3D geometric clustering.", styles["Italic"]))
    else:
        story.append(Paragraph("No detected objects stored for this dataset.", styles["Normal"]))
    story.append(Spacer(1, 14))

    # Reconstruction & Measurements
    story.append(Paragraph("4. 3D Reconstruction & Spatial Measurements", styles["Heading2"]))
    rec = payload.get("reconstruction")
    if rec:
        story.append(
            Paragraph(
                f"Method: {rec['method']} | Vertices: {rec['vertex_count']:,} | Triangles: {rec['triangle_count']:,} | "
                f"Surface Area: {rec['surface_area_m2']} m² | Building Footprints: {rec['building_footprint_count']}",
                styles["Normal"],
            )
        )
        story.append(Spacer(1, 8))

    meas = payload.get("measurements") or []
    if meas:
        m_rows = [["Label", "Type", "Value", "Estimated"]]
        for m in meas:
            m_rows.append([m["label"], m["type"], f"{m['value']} {m['unit']}", "Yes" if m["is_estimated"] else "No"])
        t_m = Table(m_rows, colWidths=[180, 90, 140, 90])
        t_m.setStyle(
            TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("PADDING", (0, 0), (-1, -1), 4),
            ])
        )
        story.append(t_m)
    else:
        story.append(Paragraph("No saved spatial measurements.", styles["Normal"]))

    doc.build(story)
