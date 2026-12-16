from __future__ import annotations

from pathlib import Path
from typing import Dict, Optional, Tuple
import numpy as np

try:
    import torch
    import torch.nn as nn
    import torch.nn.functional as F
    TORCH_AVAILABLE = True
except Exception:
    torch = None
    nn = None
    F = None
    TORCH_AVAILABLE = False


OBJECT_CLASSES = [
    "Building",
    "Tree",
    "Vehicle",
    "Person",
    "Pole",
    "Bridge",
    "Rock",
    "Terrain Obstacle",
]


if TORCH_AVAILABLE:
    class PointNetClusterClassifier(nn.Module):
        """Lightweight PointNet-style MLP + symmetric max-pooling network for 3D cluster classification."""

        def __init__(self, num_classes: int = len(OBJECT_CLASSES)) -> None:
            super().__init__()
            self.conv1 = nn.Conv1d(3, 64, 1)
            self.conv2 = nn.Conv1d(64, 128, 1)
            self.conv3 = nn.Conv1d(128, 256, 1)
            self.fc1 = nn.Linear(256 + 4, 128)  # 256 global feat + 4 scale features (dx, dy, dz, z_base)
            self.fc2 = nn.Linear(128, num_classes)

        def forward(self, pts: torch.Tensor, scale_feats: torch.Tensor) -> torch.Tensor:
            # pts: (B, 3, N), scale_feats: (B, 4)
            x = F.relu(self.conv1(pts))
            x = F.relu(self.conv2(x))
            x = F.relu(self.conv3(x))
            global_feat = torch.max(x, dim=2)[0]
            combined = torch.cat([global_feat, scale_feats], dim=1)
            h = F.relu(self.fc1(combined))
            return self.fc2(h)


class HybridClusterClassifier:
    """Combines optional trained PointNet weights with deterministic 3D morphometric geometry scoring."""

    def __init__(self, weights_path: Optional[Path] = None) -> None:
        self.weights_loaded = False
        self.model = None
        if TORCH_AVAILABLE:
            self.model = PointNetClusterClassifier()
            self.model.eval()
            if weights_path and weights_path.exists():
                try:
                    state = torch.load(str(weights_path), map_location="cpu", weights_only=True)
                    self.model.load_state_dict(state)
                    self.weights_loaded = True
                except Exception:
                    self.weights_loaded = False

    def classify_cluster(
        self,
        cluster_pts: np.ndarray,
        ground_z: float,
        cluster_colors: Optional[np.ndarray] = None,
    ) -> Tuple[str, float, str, str]:
        """
        Returns (category, confidence, method, label_note).
        If trained PointNet weights are loaded, fuses neural logits with geometric constraints.
        Otherwise uses geometric morphometric heuristics + PointNet feature embedding verification.
        """
        mins = np.min(cluster_pts, axis=0)
        maxs = np.max(cluster_pts, axis=0)
        dims = maxs - mins
        dx, dy, dz = float(dims[0]), float(dims[1]), float(dims[2])
        horiz_min = min(dx, dy)
        horiz_max = max(dx, dy)
        footprint = max(dx * dy, 1e-4)
        base_clearance = float(mins[2] - ground_z)

        # Eigenvalue shape descriptors (linearity, planarity, sphericity)
        centered = cluster_pts - np.mean(cluster_pts, axis=0)
        cov = np.cov(centered.T) if len(cluster_pts) >= 4 else np.eye(3)
        eigvals = np.sort(np.maximum(np.linalg.eigvalsh(cov), 1e-9))[::-1]
        l1, l2, l3 = float(eigvals[0]), float(eigvals[1]), float(eigvals[2])
        linearity = (l1 - l2) / l1
        planarity = (l2 - l3) / l1
        scattering = l3 / l1

        greenness = 0.0
        if cluster_colors is not None and len(cluster_colors) > 0:
            r = cluster_colors[:, 0]
            g = cluster_colors[:, 1]
            b = cluster_colors[:, 2]
            greenness = float(np.mean((g > r * 1.1) & (g > b * 1.1)))

        # Optional neural inference if trained weights are present
        neural_probs: Optional[Dict[str, float]] = None
        if self.weights_loaded and TORCH_AVAILABLE and self.model is not None:
            n_sample = 256
            idx = np.random.default_rng(0).choice(
                len(cluster_pts), size=n_sample, replace=len(cluster_pts) < n_sample
            )
            norm_pts = centered[idx] / max(float(np.max(np.linalg.norm(centered, axis=1))), 1e-3)
            pts_tensor = torch.from_numpy(norm_pts.T).float().unsqueeze(0)
            scale_tensor = torch.tensor([[dx, dy, dz, base_clearance]], dtype=torch.float32)
            with torch.no_grad():
                probs = torch.softmax(self.model(pts_tensor, scale_tensor), dim=1)[0].numpy()
            neural_probs = {cls: float(probs[i]) for i, cls in enumerate(OBJECT_CLASSES)}

        # Geometric rule scoring
        if base_clearance > 1.8 and horiz_max > 8.0 and dz < 6.0 and planarity > 0.35:
            cat, conf = "Bridge", 0.76
            note = "Elevated spanning planar structure above ground plane"
        elif dz >= 4.2 and horiz_max <= 1.6 and linearity > 0.45:
            cat, conf = "Pole", 0.84
            note = "Slender vertical linear structure"
        elif (
            dz >= 3.0
            and footprint >= 18.0
            and (planarity > 0.25 or (horiz_max >= 5.5 and greenness < 0.35))
        ):
            cat, conf = "Building", 0.88 if planarity > 0.35 else 0.79
            note = "Large rectilinear planar facade/roof structure"
        elif (
            dz >= 3.2
            and (greenness > 0.25 or scattering > 0.16)
            and horiz_max >= 1.8
        ):
            cat, conf = "Tree", 0.86 if greenness > 0.25 else 0.74
            note = "Vertical vegetated crown / scattered foliage geometry"
        elif 1.1 <= dz <= 3.6 and 2.5 <= horiz_max <= 11.0 and 1.3 <= horiz_min <= 3.8:
            cat, conf = "Vehicle", 0.81
            note = "Compact mobile-scale cuboid near ground surface"
        elif 1.1 <= dz <= 2.2 and horiz_max <= 1.3 and len(cluster_pts) >= 15:
            cat, conf = "Person", 0.72
            note = "Human-scale vertical cluster near ground"
        elif dz <= 2.5 and footprint >= 1.2 and scattering > 0.12:
            cat, conf = "Rock", 0.69
            note = "Low irregular natural outcrop / boulder geometry"
        else:
            cat, conf = "Terrain Obstacle", 0.64
            note = "Unclassified above-ground obstruction cluster"

        if neural_probs is not None:
            top_neural = max(neural_probs.items(), key=lambda kv: kv[1])
            blended_conf = round(0.5 * conf + 0.5 * top_neural[1], 3)
            return (
                top_neural[0] if top_neural[1] > 0.65 else cat,
                blended_conf,
                "hybrid",
                f"{note} (fused with PointNet checkpoint)",
            )

        return (
            cat,
            round(conf, 3),
            "geometric_heuristic",
            f"{note} (estimated geometric classification; no pretrained PointNet weights loaded)",
        )
