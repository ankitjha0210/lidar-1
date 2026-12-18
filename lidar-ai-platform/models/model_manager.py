from __future__ import annotations

import importlib.util
import shutil
from pathlib import Path
from typing import Any, Dict, List

try:
    import torch
    TORCH_AVAILABLE = True
except Exception:
    torch = None
    TORCH_AVAILABLE = False


def _pkg_installed(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def get_hardware_profile(models_dir: Path) -> Dict[str, Any]:
    cuda_available = bool(TORCH_AVAILABLE and torch.cuda.is_available())
    gpu_name = None
    vram_gb = 0.0
    if cuda_available:
        try:
            gpu_name = torch.cuda.get_device_name(0)
            props = torch.cuda.get_device_properties(0)
            vram_gb = round(props.total_memory / (1024 ** 3), 2)
        except Exception:
            cuda_available = False

    usage = shutil.disk_usage(str(models_dir))
    free_disk_gb = round(usage.free / (1024 ** 3), 2)

    low_vram_mode = bool(cuda_available and vram_gb <= 6.5)
    recommended_dtype = "float16" if cuda_available else "float32"

    return {
        "torch_available": TORCH_AVAILABLE,
        "cuda_available": cuda_available,
        "device": "cuda:0" if cuda_available else "cpu",
        "gpu_name": gpu_name,
        "vram_gb": vram_gb,
        "low_vram_6gb_optimization": low_vram_mode,
        "recommended_dtype": recommended_dtype,
        "free_disk_gb": free_disk_gb,
    }


def list_model_registry(models_dir: Path, weights_dir: Path) -> Dict[str, Any]:
    hw = get_hardware_profile(models_dir)
    has_transformers = _pkg_installed("transformers")
    has_ultralytics = _pkg_installed("ultralytics")
    has_open3d = _pkg_installed("open3d")
    has_sam2 = _pkg_installed("sam2")

    pointnet_ckpt = (weights_dir / "pointnet_lidar.pt").exists()

    models: List[Dict[str, Any]] = [
        {
            "id": "open3d_dbscan_morphometric",
            "name": "Open3D RANSAC + DBSCAN 3D Clusterer",
            "modality": "3D LiDAR Point Cloud",
            "status": "ready" if has_open3d else "unavailable",
            "loaded": has_open3d,
            "vram_required_gb": 0.0,
            "disk_required_gb": 0.0,
            "device": "cpu",
            "notes": "Active deterministic 3D ground segmentation, clustering, and morphometric analysis.",
            "install_hint": "pip install open3d",
        },
        {
            "id": "pointnet_classifier",
            "name": "PointNetClusterClassifier (PyTorch)",
            "modality": "3D LiDAR Point Cloud",
            "status": "ready" if (TORCH_AVAILABLE and pointnet_ckpt) else "weights_missing",
            "loaded": bool(TORCH_AVAILABLE and pointnet_ckpt),
            "vram_required_gb": 0.4,
            "disk_required_gb": 0.05,
            "device": hw["device"],
            "notes": (
                "Loaded trained PointNet checkpoint."
                if pointnet_ckpt
                else "Architecture initialized; place trained weights at models/weights/pointnet_lidar.pt to enable neural logits."
            ),
            "install_hint": "Place pointnet_lidar.pt in lidar-ai-platform/models/weights/",
        },
        {
            "id": "owlvit_open_vocab",
            "name": "OWL-ViT (google/owlvit-base-patch32)",
            "modality": "2D Open-Vocabulary Vision",
            "status": "ready" if has_transformers else "not_installed",
            "loaded": False,
            "vram_required_gb": 1.8,
            "disk_required_gb": 0.65,
            "device": hw["device"],
            "notes": "Compact open-vocabulary 2D detector suitable for 6 GB GPUs (FP16) or CPU.",
            "install_hint": "pip install transformers accelerate (auto-downloads ~650 MB on first explicit load if disk >= 2 GB)",
        },
        {
            "id": "grounding_dino",
            "name": "Grounding DINO (IDEA-Research/grounding-dino-tiny)",
            "modality": "2D Open-Vocabulary Vision",
            "status": "ready" if has_transformers else "not_installed",
            "loaded": False,
            "vram_required_gb": 2.4,
            "disk_required_gb": 0.75,
            "device": hw["device"],
            "notes": "Tiny variant optimized for 6 GB VRAM GPUs.",
            "install_hint": "pip install transformers timm",
        },
        {
            "id": "yolo_world",
            "name": "YOLO-World (yolov8s-worldv2)",
            "modality": "2D Open-Vocabulary Vision",
            "status": "ready" if has_ultralytics else "not_installed",
            "loaded": False,
            "vram_required_gb": 1.2,
            "disk_required_gb": 0.15,
            "device": hw["device"],
            "notes": "Fast open-vocabulary detector (~1.2 GB VRAM).",
            "install_hint": "pip install ultralytics",
        },
        {
            "id": "sam2_segmentation",
            "name": "Segment Anything Model 2 (sam2-hiera-tiny)",
            "modality": "2D Segmentation + Masking",
            "status": "ready" if (has_sam2 or has_transformers) else "not_installed",
            "loaded": False,
            "vram_required_gb": 2.8,
            "disk_required_gb": 0.25,
            "device": hw["device"],
            "notes": "Tiny Hiera backbone selected to fit comfortably within 6 GB VRAM.",
            "install_hint": "pip install sam2 (or transformers>=4.46)",
        },
    ]

    return {
        "hardware": hw,
        "models": models,
        "policy": "Large external weights are never downloaded automatically without sufficient disk space and explicit user action.",
    }
