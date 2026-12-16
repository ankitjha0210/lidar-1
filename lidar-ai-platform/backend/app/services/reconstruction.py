from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List
import numpy as np

from .pointcloud_io import OPEN3D_AVAILABLE, ParsedPointCloud

if OPEN3D_AVAILABLE:
    import open3d as o3d


def run_reconstruction_pipeline(
    parsed: ParsedPointCloud,
    output_mesh_path: Path,
    method: str = "poisson",
    depth: int = 7,
) -> Dict[str, Any]:
    if not OPEN3D_AVAILABLE:
        raise RuntimeError("Open3D is required for 3D surface reconstruction.")

    pts = parsed.points
    if len(pts) < 50:
        raise ValueError("Need at least 50 points for 3D surface reconstruction.")

    # Subsample if huge for stable reconstruction memory usage
    if len(pts) > 80000:
        rng = np.random.default_rng(19)
        idx = rng.choice(len(pts), size=80000, replace=False)
        work_pts = pts[idx]
    else:
        work_pts = pts

    pcd = o3d.geometry.PointCloud()
    pcd.points = o3d.utility.Vector3dVector(work_pts.astype(np.float64))

    # Ground extraction via RANSAC plane
    _, inliers = pcd.segment_plane(
        distance_threshold=0.35, ransac_n=3, num_iterations=600
    )
    ground_point_count = int(len(inliers))

    # Estimate building footprint clusters above ground
    above_pcd = pcd.select_by_index(inliers, invert=True)
    building_footprint_count = 0
    if len(above_pcd.points) > 50:
        labels = np.array(
            above_pcd.cluster_dbscan(eps=1.25, min_points=40, print_progress=False)
        )
        above_pts = np.asarray(above_pcd.points)
        for lbl in [l for l in np.unique(labels) if l >= 0]:
            cpts = above_pts[labels == lbl]
            dims = np.max(cpts, axis=0) - np.min(cpts, axis=0)
            if dims[2] >= 2.8 and (dims[0] * dims[1]) >= 16.0:
                building_footprint_count += 1

    # Estimate oriented normals for mesh reconstruction
    pcd.estimate_normals(
        search_param=o3d.geometry.KDTreeSearchParamHybrid(radius=2.0, max_nn=30)
    )
    pcd.orient_normals_consistent_tangent_plane(15)

    if method == "ball_pivoting":
        distances = pcd.compute_nearest_neighbor_distance()
        avg_dist = float(np.mean(distances)) if len(distances) > 0 else 0.5
        radii = [avg_dist * 1.5, avg_dist * 3.0, avg_dist * 5.0]
        mesh = o3d.geometry.TriangleMesh.create_from_point_cloud_ball_pivoting(
            pcd, o3d.utility.DoubleVector(radii)
        )
    elif method == "alpha_shape":
        distances = pcd.compute_nearest_neighbor_distance()
        avg_dist = float(np.mean(distances)) if len(distances) > 0 else 0.5
        alpha = max(avg_dist * 4.5, 0.8)
        mesh = o3d.geometry.TriangleMesh.create_from_point_cloud_alpha_shape(pcd, alpha)
    else:
        # Screened Poisson reconstruction + density quantile trimming
        mesh, densities = o3d.geometry.TriangleMesh.create_from_point_cloud_poisson(
            pcd, depth=depth
        )
        densities_arr = np.asarray(densities)
        if len(densities_arr) > 0:
            threshold = np.quantile(densities_arr, 0.04)
            mesh.remove_vertices_by_mask(densities_arr < threshold)

    mesh.remove_degenerate_triangles()
    mesh.remove_duplicated_triangles()
    mesh.remove_duplicated_vertices()
    mesh.compute_vertex_normals()

    vertex_count = int(len(mesh.vertices))
    triangle_count = int(len(mesh.triangles))
    surface_area_m2 = float(mesh.get_surface_area()) if triangle_count > 0 else 0.0
    is_watertight = bool(mesh.is_watertight()) if triangle_count > 0 else False

    volume_estimate_m3: float | None = None
    if is_watertight and triangle_count > 0:
        try:
            volume_estimate_m3 = round(abs(float(mesh.get_volume())), 3)
        except Exception:
            volume_estimate_m3 = None
    elif triangle_count > 0:
        # Provide bounding-hull/relief estimate clearly marked as non-watertight approximation if needed, or leave None
        try:
            hull, _ = pcd.compute_convex_hull()
            volume_estimate_m3 = round(abs(float(hull.get_volume())), 3)
        except Exception:
            volume_estimate_m3 = None

    o3d.io.write_triangle_mesh(str(output_mesh_path), mesh)

    # Decimate for fast browser Three.js preview if > 25k triangles
    preview_mesh = mesh
    if triangle_count > 25000:
        preview_mesh = mesh.simplify_quadric_decimation(target_number_of_triangles=25000)
        preview_mesh.compute_vertex_normals()

    verts = np.asarray(preview_mesh.vertices, dtype=np.float32)
    tris = np.asarray(preview_mesh.triangles, dtype=np.int32)
    norms = np.asarray(preview_mesh.vertex_normals, dtype=np.float32)

    return {
        "method": method,
        "vertex_count": vertex_count,
        "triangle_count": triangle_count,
        "surface_area_m2": round(surface_area_m2, 2),
        "volume_estimate_m3": volume_estimate_m3,
        "is_watertight": is_watertight,
        "ground_point_count": ground_point_count,
        "building_footprint_count": building_footprint_count,
        "preview_payload": {
            "vertices": verts.reshape(-1).round(3).tolist(),
            "indices": tris.reshape(-1).tolist(),
            "normals": norms.reshape(-1).round(3).tolist(),
        },
    }
