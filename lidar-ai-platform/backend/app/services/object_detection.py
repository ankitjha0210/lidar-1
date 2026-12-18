from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List
import sys
import uuid
import numpy as np

from ..config import BASE_DIR, WEIGHTS_DIR
from .pointcloud_io import OPEN3D_AVAILABLE, ParsedPointCloud
from .scene_understanding import analyze_scene_relationships

if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from models.pointnet_classifier import HybridClusterClassifier, TORCH_AVAILABLE  # noqa: E402

if OPEN3D_AVAILABLE:
    import open3d as o3d


def run_object_detection_pipeline(
    parsed: ParsedPointCloud,
    dataset_id: str,
    use_neural_classifier: bool = True,
) -> Dict[str, Any]:
    """
    Runs ground-plane segmentation + Euclidean DBSCAN clustering + morphometric/PointNet classification.
    Also detects planar Road corridors along the ground surface.
    """
    if not OPEN3D_AVAILABLE:
        raise RuntimeError("Open3D is required for 3D object detection clustering.")

    pts = parsed.points
    colors = parsed.colors
    n_total = len(pts)

    # Downsample very dense clouds for interactive clustering speed while preserving spatial bounds
    max_cluster_pts = 90000
    if n_total > max_cluster_pts:
        rng = np.random.default_rng(7)
        idx = rng.choice(n_total, size=max_cluster_pts, replace=False)
        work_pts = pts[idx]
        work_cols = colors[idx] if colors is not None else None
    else:
        work_pts = pts
        work_cols = colors

    pcd = o3d.geometry.PointCloud()
    pcd.points = o3d.utility.Vector3dVector(work_pts.astype(np.float64))
    if work_cols is not None:
        pcd.colors = o3d.utility.Vector3dVector(work_cols.astype(np.float64))

    # 1. Ground segmentation via RANSAC plane
    plane_model, inliers = pcd.segment_plane(
        distance_threshold=0.35, ransac_n=3, num_iterations=800
    )
    inlier_mask = np.zeros(len(work_pts), dtype=bool)
    inlier_mask[inliers] = True
    ground_pts = work_pts[inlier_mask]
    ground_cols = work_cols[inlier_mask] if work_cols is not None else None
    ground_z = float(np.median(ground_pts[:, 2])) if len(ground_pts) > 0 else float(np.percentile(work_pts[:, 2], 10))

    # Keep only points meaningfully above the local ground plane
    # Estimate local ground z via coarse 2D grid minimum if terrain varies
    above_mask = ~inlier_mask
    above_pts = work_pts[above_mask]
    above_cols = work_cols[above_mask] if work_cols is not None else None

    weights_path = WEIGHTS_DIR / "pointnet_lidar.pt" if use_neural_classifier else None
    classifier = HybridClusterClassifier(weights_path=weights_path)

    detected_objects: List[Dict[str, Any]] = []

    # 2. Check for flat Road corridor strip within ground points
    if len(ground_pts) >= 250:
        # Look for dense, low-roughness neutral-gray or linear corridor strip
        if ground_cols is not None:
            sat = np.max(ground_cols, axis=1) - np.min(ground_cols, axis=1)
            gray_mask = (sat < 0.09) & (np.mean(ground_cols, axis=1) < 0.45)
            road_pts = ground_pts[gray_mask]
        else:
            road_pts = np.empty((0, 3), dtype=np.float32)

        if len(road_pts) >= 200:
            road_cols_arr = ground_cols[gray_mask] if ground_cols is not None else None
            r_min = np.min(road_pts, axis=0)
            r_max = np.max(road_pts, axis=0)
            r_dims = r_max - r_min
            r_center = (r_min + r_max) / 2.0
            if max(float(r_dims[0]), float(r_dims[1])) >= 12.0:
                mean_rgb = [round(float(v), 3) for v in np.mean(road_cols_arr, axis=0)] if (ground_cols is not None and len(road_pts) > 0) else None
                detected_objects.append(
                    {
                        "id": str(uuid.uuid4()),
                        "dataset_id": dataset_id,
                        "category": "Road",
                        "classification_method": "geometric_heuristic",
                        "is_estimated": True,
                        "status_tier": "probable",
                        "mean_rgb": mean_rgb,
                        "confidence": 0.78,
                        "center": [round(float(v), 3) for v in r_center],
                        "dimensions": [
                            round(float(r_dims[0]), 3),
                            round(float(r_dims[1]), 3),
                            round(max(float(r_dims[2]), 0.15), 3),
                        ],
                        "min_bounds": [round(float(v), 3) for v in r_min],
                        "max_bounds": [round(float(v), 3) for v in r_max],
                        "point_count": int(len(road_pts)),
                        "label_note": "Low-roughness planar corridor on ground surface (estimated)",
                    }
                )

    # 3. DBSCAN clustering on above-ground points
    if len(above_pts) >= 20:
        above_pcd = o3d.geometry.PointCloud()
        above_pcd.points = o3d.utility.Vector3dVector(above_pts.astype(np.float64))
        labels = np.array(
            above_pcd.cluster_dbscan(eps=1.15, min_points=25, print_progress=False)
        )
        unique_labels = [lbl for lbl in np.unique(labels) if lbl >= 0]

        for lbl in unique_labels[:120]:  # cap to prevent huge noise explosion
            cmask = labels == lbl
            cpts = above_pts[cmask]
            if len(cpts) < 25:
                continue
            ccols = above_cols[cmask] if above_cols is not None else None

            mins = np.min(cpts, axis=0)
            maxs = np.max(cpts, axis=0)
            dims = maxs - mins
            center = (mins + maxs) / 2.0

            # Skip tiny sensor noise
            if float(np.max(dims)) < 0.35:
                continue

            cat, conf, method, note = classifier.classify_cluster(
                cpts, ground_z=ground_z, cluster_colors=ccols
            )

            # Unknown Object Discovery: do not invent a category when uncertain
            if conf < 0.67 or cat == "Terrain Obstacle":
                if conf < 0.67:
                    cat = "Unknown Object – Requires Classification"
                    status_tier = "unknown"
                    note = f"Unrecognized 3D anomaly cluster (conf={conf:.2f}); manual classification recommended"
                else:
                    status_tier = "uncertain"
            elif conf >= 0.83 and classifier.weights_loaded:
                status_tier = "confirmed"
            elif conf >= 0.78:
                status_tier = "probable"
            else:
                status_tier = "uncertain"

            mean_rgb = (
                [round(float(v), 3) for v in np.mean(ccols, axis=0)]
                if ccols is not None and len(ccols) > 0
                else None
            )

            detected_objects.append(
                {
                    "id": str(uuid.uuid4()),
                    "dataset_id": dataset_id,
                    "category": cat,
                    "classification_method": method,
                    "is_estimated": True if not classifier.weights_loaded else False,
                    "status_tier": status_tier,
                    "mean_rgb": mean_rgb,
                    "confidence": conf,
                    "center": [round(float(v), 3) for v in center],
                    "dimensions": [round(float(v), 3) for v in dims],
                    "min_bounds": [round(float(v), 3) for v in mins],
                    "max_bounds": [round(float(v), 3) for v in maxs],
                    "point_count": int(len(cpts)),
                    "label_note": note,
                }
            )

    category_counts: Dict[str, int] = {}
    for obj in detected_objects:
        cat = obj["category"]
        category_counts[cat] = category_counts.get(cat, 0) + 1

    scene_understanding = analyze_scene_relationships(detected_objects)

    return {
        "dataset_id": dataset_id,
        "total_objects": len(detected_objects),
        "category_counts": category_counts,
        "scene_understanding": scene_understanding,
        "model_info": {
            "neural_model": "PointNetClusterClassifier (PyTorch)" if TORCH_AVAILABLE else "Unavailable",
            "geometric_pipeline": "Open3D RANSAC Ground Plane + DBSCAN 3D Clustering",
            "weights_loaded": classifier.weights_loaded,
            "note": (
                "Fused neural + geometric detections"
                if classifier.weights_loaded
                else "Estimated classifications from Open3D 3D clustering and morphometric geometry (no pretrained PointNet checkpoint loaded in models/weights/pointnet_lidar.pt)."
            ),
        },
        "objects": detected_objects,
    }
