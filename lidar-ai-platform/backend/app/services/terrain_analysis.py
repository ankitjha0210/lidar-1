from __future__ import annotations

from typing import Any, Dict, List, Tuple
import numpy as np
from scipy.ndimage import distance_transform_edt, gaussian_filter, minimum_filter

from .pointcloud_io import ParsedPointCloud


def _fill_nan_nearest(grid: np.ndarray) -> np.ndarray:
    mask = np.isnan(grid)
    if not np.any(mask):
        return grid
    if np.all(mask):
        return np.zeros_like(grid)
    _, indices = distance_transform_edt(mask, return_indices=True)
    return grid[tuple(indices)]


def _extract_contours(
    dem: np.ndarray,
    min_x: float,
    max_x: float,
    min_y: float,
    max_y: float,
    num_levels: int = 8,
) -> List[Dict[str, Any]]:
    """Lightweight Marching Squares contour line segment extractor."""
    z_min = float(np.min(dem))
    z_max = float(np.max(dem))
    if z_max - z_min < 0.25:
        return []

    rows, cols = dem.shape
    dx = (max_x - min_x) / max(cols - 1, 1)
    dy = (max_y - min_y) / max(rows - 1, 1)

    levels = np.linspace(z_min + (z_max - z_min) * 0.1, z_max - (z_max - z_min) * 0.1, num_levels)
    contours: List[Dict[str, Any]] = []

    for lvl in levels:
        segments: List[List[List[float]]] = []
        for r in range(rows - 1):
            for c in range(cols - 1):
                z00 = dem[r, c]
                z10 = dem[r, c + 1]
                z11 = dem[r + 1, c + 1]
                z01 = dem[r + 1, c]

                pts_edge: List[Tuple[float, float]] = []
                edges = [
                    ((c, r), (c + 1, r), z00, z10),
                    ((c + 1, r), (c + 1, r + 1), z10, z11),
                    ((c + 1, r + 1), (c, r + 1), z11, z01),
                    ((c, r + 1), (c, r), z01, z00),
                ]
                for (x0, y0), (x1, y1), za, zb in edges:
                    if (za < lvl <= zb) or (zb < lvl <= za):
                        t = (lvl - za) / (zb - za) if abs(zb - za) > 1e-9 else 0.5
                        px = min_x + (x0 + t * (x1 - x0)) * dx
                        py = min_y + (y0 + t * (y1 - y0)) * dy
                        pts_edge.append((round(float(px), 2), round(float(py), 2)))

                if len(pts_edge) >= 2:
                    segments.append([[pts_edge[0][0], pts_edge[0][1]], [pts_edge[1][0], pts_edge[1][1]]])
                    if len(pts_edge) == 4:
                        segments.append([[pts_edge[2][0], pts_edge[2][1]], [pts_edge[3][0], pts_edge[3][1]]])

        if segments:
            contours.append(
                {
                    "elevation": round(float(lvl), 2),
                    "segments": segments[:800],  # cap payload size cleanly
                }
            )
    return contours


def run_terrain_analysis_pipeline(
    parsed: ParsedPointCloud,
    grid_size: int = 64,
) -> Dict[str, Any]:
    pts = parsed.points
    x, y, z = pts[:, 0], pts[:, 1], pts[:, 2]

    min_x, max_x = float(np.min(x)), float(np.max(x))
    min_y, max_y = float(np.min(y)), float(np.max(y))
    span_x = max(max_x - min_x, 1.0)
    span_y = max(max_y - min_y, 1.0)

    cols = grid_size
    rows = grid_size
    res_x = span_x / cols
    res_y = span_y / rows
    res_m = float((res_x + res_y) / 2.0)

    col_idx = np.clip(((x - min_x) / span_x * (cols - 1)).astype(int), 0, cols - 1)
    row_idx = np.clip(((y - min_y) / span_y * (rows - 1)).astype(int), 0, rows - 1)

    dsm_raw = np.full((rows, cols), np.nan, dtype=np.float32)
    dem_raw = np.full((rows, cols), np.nan, dtype=np.float32)
    dtm_raw = np.full((rows, cols), np.nan, dtype=np.float32)

    # Vectorized cell grouping using flat index sort
    flat_idx = row_idx * cols + col_idx
    order = np.argsort(flat_idx)
    sorted_cells = flat_idx[order]
    sorted_z = z[order]

    unique_cells, start_pos, counts = np.unique(
        sorted_cells, return_index=True, return_counts=True
    )

    ground_count = 0
    for cell, start, cnt in zip(unique_cells, start_pos, counts):
        r, c = divmod(int(cell), cols)
        cz = sorted_z[start : start + cnt]
        dsm_raw[r, c] = float(np.percentile(cz, 95))
        dem_raw[r, c] = float(np.median(cz))
        low_z = float(np.percentile(cz, 10))
        dtm_raw[r, c] = low_z
        ground_count += int(np.sum(cz <= low_z + 0.45))

    dsm = gaussian_filter(_fill_nan_nearest(dsm_raw), sigma=0.7)
    dem = gaussian_filter(_fill_nan_nearest(dem_raw), sigma=0.8)

    # Morphological ground opening for DTM bare-earth estimation
    dtm_filled = _fill_nan_nearest(dtm_raw)
    dtm_morph = minimum_filter(dtm_filled, size=3)
    dtm = gaussian_filter(dtm_morph, sigma=1.0)

    # Check if LAS classification explicitly labels ground (class 2) or morphological ground ratio is sufficient
    if parsed.classifications is not None and np.any(parsed.classifications == 2):
        ground_ratio = float(np.mean(parsed.classifications == 2))
        dtm_supported = ground_ratio >= 0.05
    else:
        ground_ratio = float(ground_count / max(len(pts), 1))
        dtm_supported = ground_ratio >= 0.15

    # Slope & Aspect on DEM (or DTM when supported)
    surface_for_slope = dtm if dtm_supported else dem
    dz_dy, dz_dx = np.gradient(surface_for_slope, res_y, res_x)
    slope_rad = np.arctan(np.hypot(dz_dx, dz_dy))
    slope_deg = np.degrees(slope_rad)

    aspect_rad = np.arctan2(-dz_dy, dz_dx)
    aspect_deg = (np.degrees(aspect_rad) + 360.0) % 360.0

    # Hillshade (Azimuth 315 deg, Altitude 45 deg)
    azimuth = np.radians(315.0)
    altitude = np.radians(45.0)
    shaded = (
        np.sin(altitude) * np.cos(slope_rad)
        + np.cos(altitude) * np.sin(slope_rad) * np.cos(azimuth - aspect_rad)
    )
    hillshade = np.clip(shaded * 255.0, 0.0, 255.0)

    # Terrain classification grid:
    # 0 = Flat Ground (<5 deg & canopy <1.5m), 1 = Moderate Slope (5-20 deg), 2 = Steep (>20 deg), 3 = Elevated Canopy/Structure (DSM - DTM >= 1.5m)
    chm = dsm - dtm
    class_grid = np.zeros((rows, cols), dtype=np.int32)
    class_grid[slope_deg >= 5.0] = 1
    class_grid[slope_deg >= 20.0] = 2
    class_grid[chm >= 1.5] = 3

    total_cells = rows * cols
    terrain_classes = {
        "Flat Ground": int(np.sum(class_grid == 0)),
        "Moderate Slope": int(np.sum(class_grid == 1)),
        "Steep Terrain": int(np.sum(class_grid == 2)),
        "Elevated Canopy / Structures": int(np.sum(class_grid == 3)),
    }

    contours = _extract_contours(dem, min_x, max_x, min_y, max_y, num_levels=8)

    elevation_stats = {
        "min_elevation_m": round(float(np.min(z)), 3),
        "max_elevation_m": round(float(np.max(z)), 3),
        "mean_elevation_m": round(float(np.mean(z)), 3),
        "std_elevation_m": round(float(np.std(z)), 3),
        "relief_m": round(float(np.max(z) - np.min(z)), 3),
        "mean_slope_deg": round(float(np.mean(slope_deg)), 2),
        "max_slope_deg": round(float(np.max(slope_deg)), 2),
        "flat_area_pct": round(float(np.sum(slope_deg < 5.0) / total_cells * 100.0), 1),
        "moderate_slope_pct": round(
            float(np.sum((slope_deg >= 5.0) & (slope_deg < 20.0)) / total_cells * 100.0), 1
        ),
        "steep_area_pct": round(float(np.sum(slope_deg >= 20.0) / total_cells * 100.0), 1),
    }

    return {
        "dtm_supported": dtm_supported,
        "ground_point_ratio": round(ground_ratio, 4),
        "elevation_stats": elevation_stats,
        "terrain_classes": terrain_classes,
        "grid": {
            "rows": rows,
            "cols": cols,
            "resolution_m": round(res_m, 3),
            "min_x": round(min_x, 3),
            "max_x": round(max_x, 3),
            "min_y": round(min_y, 3),
            "max_y": round(max_y, 3),
            "dem": np.round(dem, 3).tolist(),
            "dsm": np.round(dsm, 3).tolist(),
            "dtm": np.round(dtm, 3).tolist() if dtm_supported else None,
            "slope_deg": np.round(slope_deg, 2).tolist(),
            "aspect_deg": np.round(aspect_deg, 1).tolist(),
            "hillshade": np.round(hillshade, 1).tolist(),
            "classification_grid": class_grid.tolist(),
            "contours": contours,
        },
    }
