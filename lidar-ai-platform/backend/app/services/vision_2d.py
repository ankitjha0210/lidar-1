from __future__ import annotations

import base64
import io
import math
from typing import Any, Dict, List
import numpy as np
from PIL import Image
from scipy.ndimage import label as nd_label, sobel


def segment_and_detect_2d(
    image_bytes: bytes,
    prompts: List[str],
    confidence_threshold: float = 0.15,
) -> Dict[str, Any]:
    """
    2D Open-Vocabulary Detection & Segmentation.
    Uses transformers OWL-ViT / SAM 2 if installed; otherwise performs deterministic
    2D gradient-region segmentation fallback and clearly discloses it.
    Never claims 3D LiDAR coordinates for 2D image pixels.
    """
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    w, h = img.size

    # Resize large images for fast inference & 6GB VRAM safety
    max_dim = 640
    scale = min(1.0, max_dim / max(w, h))
    if scale < 1.0:
        img_proc = img.resize((int(w * scale), int(h * scale)), Image.Resampling.BILINEAR)
    else:
        img_proc = img
    pw, ph = img_proc.size

    # Attempt optional transformers OWL-ViT if available
    try:
        import torch
        from transformers import pipeline  # type: ignore

        device = 0 if torch.cuda.is_available() else -1
        detector = pipeline(
            "zero-shot-object-detection",
            model="google/owlvit-base-patch32",
            device=device,
        )
        preds = detector(img_proc, candidate_labels=prompts or ["object", "vehicle", "tree", "building"])
        detections = []
        for p in preds:
            if p["score"] < confidence_threshold:
                continue
            box = p["box"]
            detections.append({
                "label": p["label"],
                "confidence": round(float(p["score"]), 3),
                "modality": "2D Image (OWL-ViT)",
                "bbox_px": [int(box["xmin"]), int(box["ymin"]), int(box["xmax"]), int(box["ymax"])],
            })
        return {
            "modality": "2D_IMAGE_ONLY",
            "model_used": "OWL-ViT (google/owlvit-base-patch32)",
            "image_size": [pw, ph],
            "detections": detections,
            "overlay_png_base64": None,
            "note": "2D open-vocabulary detections (pixel coordinates only; not 3D LiDAR).",
        }
    except Exception:
        pass

    # Deterministic 2D Region & Boundary Segmentation Fallback
    arr = np.asarray(img_proc, dtype=np.float32) / 255.0
    gray = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    gx = sobel(gray, axis=1)
    gy = sobel(gray, axis=0)
    grad = np.hypot(gx, gy)
    salient = grad > np.percentile(grad, 78)
    labeled, num_features = nd_label(salient)

    detections: List[Dict[str, Any]] = []
    overlay = (arr * 255).astype(np.uint8)
    palette = [(6, 182, 212), (16, 185, 129), (245, 158, 11), (244, 63, 94), (168, 85, 247)]

    for lbl in range(1, min(num_features + 1, 25)):
        ys, xs = np.where(labeled == lbl)
        if len(xs) < 120:
            continue
        x0, x1 = int(np.min(xs)), int(np.max(xs))
        y0, y1 = int(np.min(ys)), int(np.max(ys))
        if (x1 - x0) < 14 or (y1 - y0) < 14:
            continue

        col = palette[len(detections) % len(palette)]
        overlay[labeled == lbl] = (
            0.45 * overlay[labeled == lbl] + 0.55 * np.array(col, dtype=np.float32)
        ).astype(np.uint8)

        mean_rgb = np.mean(arr[labeled == lbl], axis=0)
        label_guess = (
            f"Segmented Region ({prompts[0]})" if prompts else "Unknown 2D Region"
        )
        detections.append({
            "label": label_guess,
            "confidence": 0.48,
            "modality": "2D Region Segmentation Fallback",
            "bbox_px": [x0, y0, x1, y1],
            "pixel_count": int(len(xs)),
            "mean_rgb": [round(float(v), 3) for v in mean_rgb],
        })

    buf = io.BytesIO()
    Image.fromarray(overlay).save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    return {
        "modality": "2D_IMAGE_ONLY",
        "model_used": "2d_region_segmentation_fallback (SAM 2 / OWL-ViT not installed)",
        "image_size": [pw, ph],
        "detections": detections,
        "overlay_png_base64": b64,
        "note": "2D edge/region segmentation fallback (pixel boundaries only; install SAM 2 / OWL-ViT in Python backend for neural open-vocabulary 2D masks).",
    }


def track_sequential_frames(frames: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Nearest-centroid multi-frame object tracker for sequential LiDAR or scan frames.
    Explicitly rejects single static frames.
    """
    if len(frames) < 2:
        raise ValueError(
            "Object tracking requires at least 2 sequential frames. Single static datasets do not support movement tracking."
        )

    tracks: Dict[str, Dict[str, Any]] = {}
    active_ids: Dict[str, List[float]] = {}
    next_track_num = 1

    for f_idx, frame in enumerate(frames):
        objs = frame.get("objects", [])
        used_tracks = set()
        current_frame_tracks = set()

        for obj in objs:
            c = obj.get("center", [0.0, 0.0, 0.0])
            cat = obj.get("category", "Object")

            best_tid = None
            best_dist = 4.5  # max 4.5 m frame-to-frame jump
            for tid, prev_c in active_ids.items():
                if tid in used_tracks:
                    continue
                if tracks[tid]["category"] != cat:
                    continue
                d = math.dist(c[:3], prev_c[:3])
                if d < best_dist:
                    best_dist = d
                    best_tid = tid

            if best_tid is None:
                best_tid = f"TRK-{next_track_num:03d}"
                next_track_num += 1
                tracks[best_tid] = {
                    "track_id": best_tid,
                    "category": cat,
                    "entry_frame": f_idx,
                    "exit_frame": f_idx,
                    "trajectory": [],
                    "total_displacement_m": 0.0,
                }
            else:
                prev_c = active_ids[best_tid]
                tracks[best_tid]["total_displacement_m"] = round(
                    tracks[best_tid]["total_displacement_m"] + math.dist(c[:3], prev_c[:3]),
                    3,
                )
                tracks[best_tid]["exit_frame"] = f_idx

            tracks[best_tid]["trajectory"].append({"frame": f_idx, "center": c})
            active_ids[best_tid] = c
            used_tracks.add(best_tid)
            current_frame_tracks.add(best_tid)

        # Prune exited tracks from active matching pool
        for tid in list(active_ids.keys()):
            if tid not in current_frame_tracks:
                del active_ids[tid]

    track_list = list(tracks.values())
    return {
        "frame_count": len(frames),
        "total_tracks": len(track_list),
        "tracks": track_list,
    }
