from __future__ import annotations

from typing import List, Tuple
import numpy as np


def compute_measurement(
    measurement_type: str, points: List[List[float]]
) -> Tuple[float, str, bool]:
    """
    Computes spatial measurement from 3D coordinates in meters.
    Returns (value, unit, is_estimated).
    """
    pts = np.asarray(points, dtype=np.float64)
    if pts.ndim != 2 or pts.shape[1] < 3:
        raise ValueError("Points must be a list of [x, y, z] coordinates.")
    pts = pts[:, :3]

    if measurement_type == "distance":
        if len(pts) < 2:
            raise ValueError("Distance measurement requires at least 2 points.")
        diffs = np.diff(pts, axis=0)
        total = float(np.sum(np.linalg.norm(diffs, axis=1)))
        return round(total, 4), "m", False

    if measurement_type == "height":
        if len(pts) < 2:
            raise ValueError("Height measurement requires at least 2 points.")
        dz = abs(float(pts[-1, 2] - pts[0, 2]))
        return round(dz, 4), "m", False

    if measurement_type == "coordinate":
        # Return elevation Z of inspected coordinate (full XYZ is stored in points)
        return round(float(pts[0, 2]), 4), "m (Z)", False

    if measurement_type == "area":
        if len(pts) < 3:
            raise ValueError("Area estimation requires at least 3 polygon points.")
        # Planar horizontal XY shoelace area
        x = pts[:, 0]
        y = pts[:, 1]
        area = 0.5 * abs(float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))))
        return round(area, 4), "m^2", True

    if measurement_type == "volume":
        if len(pts) < 3:
            raise ValueError("Volume estimation requires at least 3 points defining a region.")
        x = pts[:, 0]
        y = pts[:, 1]
        area = 0.5 * abs(float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))))
        z_span = max(float(np.max(pts[:, 2]) - np.min(pts[:, 2])), 0.1)
        vol = area * z_span
        return round(vol, 4), "m^3", True

    if measurement_type == "bbox":
        mins = np.min(pts, axis=0)
        maxs = np.max(pts, axis=0)
        dims = maxs - mins
        vol = float(dims[0] * dims[1] * max(dims[2], 0.01))
        return round(vol, 4), "m^3 (bbox)", True

    raise ValueError(f"Unsupported measurement type: {measurement_type}")
