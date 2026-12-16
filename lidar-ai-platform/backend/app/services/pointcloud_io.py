from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, Optional, Tuple
import numpy as np

try:
    import open3d as o3d
    OPEN3D_AVAILABLE = True
except Exception:
    o3d = None
    OPEN3D_AVAILABLE = False

try:
    import laspy
    LASPY_AVAILABLE = True
except Exception:
    laspy = None
    LASPY_AVAILABLE = False

try:
    import pye57  # type: ignore
    PYE57_AVAILABLE = True
except Exception:
    pye57 = None
    PYE57_AVAILABLE = False


@dataclass
class ParsedPointCloud:
    points: np.ndarray  # (N, 3) float32
    colors: Optional[np.ndarray] = None  # (N, 3) float32 in [0, 1]
    normals: Optional[np.ndarray] = None  # (N, 3) float32
    intensities: Optional[np.ndarray] = None  # (N,) float32 in [0, 1]
    classifications: Optional[np.ndarray] = None  # (N,) int32


def compute_bounding_box(points: np.ndarray) -> Dict[str, Any]:
    if points.size == 0:
        return {
            "min_x": 0.0,
            "min_y": 0.0,
            "min_z": 0.0,
            "max_x": 0.0,
            "max_y": 0.0,
            "max_z": 0.0,
            "size_x": 0.0,
            "size_y": 0.0,
            "size_z": 0.0,
            "center": [0.0, 0.0, 0.0],
        }
    mins = np.min(points, axis=0)
    maxs = np.max(points, axis=0)
    sizes = maxs - mins
    center = (mins + maxs) / 2.0
    return {
        "min_x": float(mins[0]),
        "min_y": float(mins[1]),
        "min_z": float(mins[2]),
        "max_x": float(maxs[0]),
        "max_y": float(maxs[1]),
        "max_z": float(maxs[2]),
        "size_x": float(sizes[0]),
        "size_y": float(sizes[1]),
        "size_z": float(sizes[2]),
        "center": [float(center[0]), float(center[1]), float(center[2])],
    }


def _clean_points(
    points: np.ndarray,
    colors: Optional[np.ndarray] = None,
    normals: Optional[np.ndarray] = None,
    intensities: Optional[np.ndarray] = None,
    classifications: Optional[np.ndarray] = None,
) -> ParsedPointCloud:
    pts = np.asarray(points, dtype=np.float32)
    if pts.ndim != 2 or pts.shape[1] < 3:
        raise ValueError("Point cloud must contain at least 3 columns (X, Y, Z).")
    pts = pts[:, :3]
    valid_mask = np.isfinite(pts).all(axis=1)
    if not np.any(valid_mask):
        raise ValueError("Point cloud contains no valid finite 3D coordinates.")

    pts = pts[valid_mask]
    if colors is not None and len(colors) == len(valid_mask):
        colors = np.asarray(colors, dtype=np.float32)[valid_mask]
        if colors.size > 0 and float(np.max(colors)) > 1.0:
            scale = 65535.0 if float(np.max(colors)) > 255.0 else 255.0
            colors = np.clip(colors / scale, 0.0, 1.0)
    else:
        colors = None

    if normals is not None and len(normals) == len(valid_mask):
        normals = np.asarray(normals, dtype=np.float32)[valid_mask]
    else:
        normals = None

    if intensities is not None and len(intensities) == len(valid_mask):
        intensities = np.asarray(intensities, dtype=np.float32)[valid_mask]
        imax = float(np.max(intensities)) if intensities.size > 0 else 1.0
        if imax > 1.0:
            intensities = np.clip(intensities / imax, 0.0, 1.0)
    else:
        intensities = None

    if classifications is not None and len(classifications) == len(valid_mask):
        classifications = np.asarray(classifications, dtype=np.int32)[valid_mask]
    else:
        classifications = None

    return ParsedPointCloud(
        points=pts,
        colors=colors,
        normals=normals,
        intensities=intensities,
        classifications=classifications,
    )


def load_point_cloud(file_path: Path) -> ParsedPointCloud:
    ext = file_path.suffix.lower()
    if not file_path.exists():
        raise FileNotFoundError(f"Point cloud file not found: {file_path}")

    if ext in {".las", ".laz"}:
        if not LASPY_AVAILABLE:
            raise RuntimeError("laspy library is not installed on the backend.")
        las = laspy.read(str(file_path))
        pts = np.vstack((las.x, las.y, las.z)).T.astype(np.float32)

        colors = None
        dim_names = set(las.point_format.dimension_names)
        if {"red", "green", "blue"}.issubset(dim_names):
            colors = np.vstack((las.red, las.green, las.blue)).T.astype(np.float32)

        intensities = None
        if "intensity" in dim_names:
            intensities = np.asarray(las.intensity, dtype=np.float32)

        classifications = None
        if "classification" in dim_names:
            classifications = np.asarray(las.classification, dtype=np.int32)

        return _clean_points(
            pts,
            colors=colors,
            intensities=intensities,
            classifications=classifications,
        )

    if ext == ".xyz":
        # Support whitespace or comma separated XYZ / XYZRGB / XYZI files
        rows = []
        with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                s = line.strip()
                if not s or s.startswith("#") or s.startswith("//"):
                    continue
                parts = s.replace(",", " ").split()
                if len(parts) < 3:
                    continue
                try:
                    vals = [float(p) for p in parts[:7]]
                    rows.append(vals)
                except ValueError:
                    # skip header line
                    if not rows:
                        continue
                    raise ValueError(f"Invalid numeric row in XYZ file: {s[:80]}")
        if not rows:
            raise ValueError("XYZ file contains no parseable 3D points.")
        arr = np.asarray(rows, dtype=np.float32)
        pts = arr[:, :3]
        colors = arr[:, 3:6] if arr.shape[1] >= 6 else None
        intensities = arr[:, 3] if arr.shape[1] == 4 else (arr[:, 6] if arr.shape[1] >= 7 else None)
        return _clean_points(pts, colors=colors, intensities=intensities)

    if ext in {".ply", ".pcd"}:
        if OPEN3D_AVAILABLE:
            pcd = o3d.io.read_point_cloud(str(file_path))
            pts = np.asarray(pcd.points, dtype=np.float32)
            if pts.size == 0:
                raise ValueError(f"No points found in {ext.upper()} file.")
            colors = np.asarray(pcd.colors, dtype=np.float32) if pcd.has_colors() else None
            normals = np.asarray(pcd.normals, dtype=np.float32) if pcd.has_normals() else None
            return _clean_points(pts, colors=colors, normals=normals)
        raise RuntimeError(f"Open3D is required to parse {ext.upper()} files.")

    if ext == ".e57":
        if PYE57_AVAILABLE:
            e57 = pye57.E57(str(file_path))
            data = e57.read_scan(0, colors=True, intensity=True)
            pts = np.vstack((data["cartesianX"], data["cartesianY"], data["cartesianZ"])).T
            colors = None
            if {"colorRed", "colorGreen", "colorBlue"}.issubset(data.keys()):
                colors = np.vstack((data["colorRed"], data["colorGreen"], data["colorBlue"])).T
            intensities = data.get("intensity")
            return _clean_points(pts, colors=colors, intensities=intensities)
        with open(file_path, "rb") as f:
            header = f.read(16)
        if not header.startswith(b"ASTM-E57"):
            raise ValueError("Invalid E57 file: missing ASTM-E57 magic header.")
        raise RuntimeError(
            "Valid E57 header detected, but optional 'pye57' C++ SDK bindings are not installed in this Python environment. Convert to PLY/LAS/LAZ or install pye57."
        )

    raise ValueError(f"Unsupported file format: {ext}")


def subsample_for_preview(
    parsed: ParsedPointCloud, max_points: int = 150000
) -> Tuple[np.ndarray, Optional[np.ndarray], Optional[np.ndarray]]:
    n = len(parsed.points)
    if n <= max_points:
        return parsed.points, parsed.colors, parsed.intensities

    rng = np.random.default_rng(42)
    idx = rng.choice(n, size=max_points, replace=False)
    idx.sort()
    pts = parsed.points[idx]
    cols = parsed.colors[idx] if parsed.colors is not None else None
    ints = parsed.intensities[idx] if parsed.intensities is not None else None
    return pts, cols, ints


def save_points_as_ply(
    file_path: Path,
    points: np.ndarray,
    colors: Optional[np.ndarray] = None,
) -> None:
    if not OPEN3D_AVAILABLE:
        # ASCII PLY fallback
        with open(file_path, "w", encoding="utf-8") as f:
            f.write("ply\nformat ascii 1.0\n")
            f.write(f"element vertex {len(points)}\n")
            f.write("property float x\nproperty float y\nproperty float z\n")
            if colors is not None:
                f.write("property uchar red\nproperty uchar green\nproperty uchar blue\n")
            f.write("end_header\n")
            if colors is not None:
                c255 = np.clip(colors * 255.0, 0, 255).astype(np.uint8)
                for p, c in zip(points, c255):
                    f.write(f"{p[0]:.4f} {p[1]:.4f} {p[2]:.4f} {c[0]} {c[1]} {c[2]}\n")
            else:
                for p in points:
                    f.write(f"{p[0]:.4f} {p[1]:.4f} {p[2]:.4f}\n")
        return

    pcd = o3d.geometry.PointCloud()
    pcd.points = o3d.utility.Vector3dVector(points.astype(np.float64))
    if colors is not None:
        pcd.colors = o3d.utility.Vector3dVector(np.clip(colors, 0.0, 1.0).astype(np.float64))
    o3d.io.write_point_cloud(str(file_path), pcd, write_ascii=False)


def generate_sample_lidar_ply(sample_key: str, output_path: Path) -> Tuple[str, ParsedPointCloud]:
    """Generate a realistic multi-object synthetic LiDAR survey scan for benchmarking and testing."""
    rng = np.random.default_rng(2026)
    pts_list = []
    cols_list = []

    def add_box(cx, cy, z0, sx, sy, sz, n_pts, color):
        # Sample faces of a 3D structure (roof + 4 walls)
        n_roof = int(n_pts * 0.45)
        n_wall = n_pts - n_roof
        rx = rng.uniform(cx - sx / 2, cx + sx / 2, n_roof)
        ry = rng.uniform(cy - sy / 2, cy + sy / 2, n_roof)
        rz = np.full(n_roof, z0 + sz) + rng.normal(0, 0.04, n_roof)
        pts_list.append(np.column_stack((rx, ry, rz)))
        cols_list.append(np.tile(color, (n_roof, 1)))

        wx = np.empty(n_wall)
        wy = np.empty(n_wall)
        wz = rng.uniform(z0, z0 + sz, n_wall)
        side = rng.integers(0, 4, n_wall)
        for i in range(n_wall):
            if side[i] == 0:
                wx[i] = cx - sx / 2 + rng.normal(0, 0.03)
                wy[i] = rng.uniform(cy - sy / 2, cy + sy / 2)
            elif side[i] == 1:
                wx[i] = cx + sx / 2 + rng.normal(0, 0.03)
                wy[i] = rng.uniform(cy - sy / 2, cy + sy / 2)
            elif side[i] == 2:
                wx[i] = rng.uniform(cx - sx / 2, cx + sx / 2)
                wy[i] = cy - sy / 2 + rng.normal(0, 0.03)
            else:
                wx[i] = rng.uniform(cx - sx / 2, cx + sx / 2)
                wy[i] = cy + sy / 2 + rng.normal(0, 0.03)
        pts_list.append(np.column_stack((wx, wy, wz)))
        cols_list.append(np.tile(np.array(color) * 0.88, (n_wall, 1)))

    def add_tree(cx, cy, z0, height, crown_r, n_pts):
        n_trunk = int(n_pts * 0.18)
        n_crown = n_pts - n_trunk
        theta_t = rng.uniform(0, 2 * np.pi, n_trunk)
        r_t = rng.uniform(0.15, 0.35, n_trunk)
        tx = cx + r_t * np.cos(theta_t)
        ty = cy + r_t * np.sin(theta_t)
        tz = rng.uniform(z0, z0 + height * 0.45, n_trunk)
        pts_list.append(np.column_stack((tx, ty, tz)))
        cols_list.append(np.tile([0.42, 0.28, 0.16], (n_trunk, 1)))

        # Spherical / irregular foliage crown
        phi = rng.uniform(0, np.pi, n_crown)
        theta = rng.uniform(0, 2 * np.pi, n_crown)
        rad = crown_r * (rng.uniform(0.35, 1.0, n_crown) ** (1 / 3))
        fx = cx + rad * np.sin(phi) * np.cos(theta)
        fy = cy + rad * np.sin(phi) * np.sin(theta)
        fz = z0 + height * 0.68 + rad * 0.8 * np.cos(phi)
        pts_list.append(np.column_stack((fx, fy, fz)))
        cols_list.append(np.tile([0.16, 0.56, 0.24], (n_crown, 1)))

    def add_pole(cx, cy, z0, height, n_pts):
        theta = rng.uniform(0, 2 * np.pi, n_pts)
        r = rng.uniform(0.08, 0.14, n_pts)
        px = cx + r * np.cos(theta)
        py = cy + r * np.sin(theta)
        pz = rng.uniform(z0, z0 + height, n_pts)
        pts_list.append(np.column_stack((px, py, pz)))
        cols_list.append(np.tile([0.75, 0.78, 0.82], (n_pts, 1)))

    if sample_key == "forest_canopy":
        title = "Alpine Forest Canopy Survey (Sample)"
        n_g = 22000
        gx = rng.uniform(-35, 35, n_g)
        gy = rng.uniform(-35, 35, n_g)
        gz = 1.8 * np.sin(gx * 0.08) + 1.2 * np.cos(gy * 0.07) + 0.04 * gx + rng.normal(0, 0.08, n_g)
        pts_list.append(np.column_stack((gx, gy, gz)))
        cols_list.append(np.tile([0.38, 0.34, 0.22], (n_g, 1)))

        tree_coords = [
            (-20, -18, 11.5, 3.8), (-12, -8, 13.0, 4.2), (-24, 6, 9.5, 3.2),
            (-5, 15, 14.0, 4.5), (8, -20, 10.5, 3.5), (14, -4, 12.5, 4.0),
            (22, 12, 11.0, 3.6), (4, 4, 15.0, 4.6), (-15, 22, 10.0, 3.1),
            (25, -16, 12.0, 3.9), (0, -14, 9.0, 3.0), (16, 24, 13.5, 4.1),
        ]
        for tx, ty, h, r in tree_coords:
            z_base = float(1.8 * np.sin(tx * 0.08) + 1.2 * np.cos(ty * 0.07) + 0.04 * tx)
            add_tree(tx, ty, z_base, h, r, 1500)

        # Boulders / rocks
        for rx, ry in [(-8, 2), (10, 10), (-18, -3)]:
            z_base = float(1.8 * np.sin(rx * 0.08) + 1.2 * np.cos(ry * 0.07) + 0.04 * rx)
            add_box(rx, ry, z_base, 2.4, 2.0, 1.3, 450, [0.55, 0.54, 0.52])
    else:
        title = "Urban Corridor & Terrain Survey (Sample)"
        # Ground + gently sloped terrain + road corridor along Y=0
        n_g = 28000
        gx = rng.uniform(-40, 40, n_g)
        gy = rng.uniform(-40, 40, n_g)
        road_mask = np.abs(gy) < 5.0
        gz = np.where(
            road_mask,
            rng.normal(0.0, 0.02, n_g),
            0.35 * np.sin(gx * 0.07) + 0.03 * np.maximum(np.abs(gy) - 5.0, 0.0) + rng.normal(0, 0.05, n_g),
        )
        gcols = np.where(
            road_mask[:, None],
            np.array([[0.25, 0.27, 0.30]]),
            np.array([[0.36, 0.44, 0.28]]),
        )
        pts_list.append(np.column_stack((gx, gy, gz)))
        cols_list.append(gcols)

        # Buildings
        add_box(-18, 16, 0.3, 12.0, 9.0, 10.5, 3800, [0.76, 0.72, 0.66])
        add_box(16, 18, 0.3, 14.0, 11.0, 14.0, 4600, [0.68, 0.73, 0.78])
        add_box(-16, -18, 0.3, 10.0, 8.0, 7.5, 2800, [0.80, 0.74, 0.68])
        add_box(18, -16, 0.3, 9.0, 9.0, 9.0, 2800, [0.70, 0.75, 0.72])

        # Vehicles on the road
        add_box(-8.0, -1.8, 0.02, 4.4, 1.9, 1.55, 900, [0.22, 0.52, 0.85])
        add_box(10.5, 2.0, 0.02, 4.8, 2.0, 1.75, 950, [0.85, 0.28, 0.25])
        add_box(2.0, -2.1, 0.02, 6.2, 2.3, 2.6, 1100, [0.88, 0.68, 0.20])

        # Streetlight poles
        for px, py in [(-22, 5.5), (0, 5.5), (22, 5.5), (-12, -5.5), (14, -5.5)]:
            add_pole(px, py, 0.05, 6.8, 260)

        # Urban trees
        for tx, ty in [(-4, 12), (4, 12), (-4, -12), (6, -13), (-28, 10), (28, -10)]:
            add_tree(tx, ty, 0.25, 8.5, 2.8, 1200)

        # Pedestrians
        for hx, hy in [(-13, 6.2), (7.5, -6.1)]:
            add_box(hx, hy, 0.05, 0.55, 0.55, 1.75, 220, [0.92, 0.60, 0.45])

    points = np.vstack(pts_list).astype(np.float32)
    colors = np.clip(np.vstack(cols_list), 0.0, 1.0).astype(np.float32)
    save_points_as_ply(output_path, points, colors)
    parsed = ParsedPointCloud(points=points, colors=colors)
    return title, parsed
