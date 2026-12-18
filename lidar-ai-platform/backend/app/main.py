from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
import json
import shutil
import uuid

from fastapi import (
    Depends,
    FastAPI,
    File,
    Form,
    HTTPException,
    Request,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy.orm import Session

from .config import (
    BASE_DIR,
    CORS_ORIGINS,
    EXPORTS_DIR,
    MAX_UPLOAD_BYTES,
    MESHES_DIR,
    MODELS_DIR,
    SUPPORTED_EXTENSIONS,
    UPLOADS_DIR,
    WEIGHTS_DIR,
)
from .database import Base, engine, get_db
from .models import (
    AnalysisReport,
    Dataset,
    DetectedObject,
    Measurement,
    ProcessingJob,
    Reconstruction,
    ScanSession,
    TerrainAnalysis,
)
from .schemas import (
    DatasetOut,
    DatasetRename,
    DetectRequest,
    MeasurementCreate,
    MeasurementOut,
    ReconstructRequest,
    ScanControlRequest,
    ScanFinalizeRequest,
    ScanIngestPoints,
    ScanSessionCreate,
    ScanSessionOut,
    TerrainRequest,
)
from .services.measurements import compute_measurement
from .services.object_detection import run_object_detection_pipeline
from .services.pointcloud_io import (
    LASPY_AVAILABLE,
    OPEN3D_AVAILABLE,
    PYE57_AVAILABLE,
    compute_bounding_box,
    generate_sample_lidar_ply,
    load_point_cloud,
    save_points_as_ply,
    subsample_for_preview,
)
from .services.reconstruction import run_reconstruction_pipeline
from .services.reports import (
    build_report_payload,
    export_report_csv,
    export_report_json,
    export_report_pdf,
)
from .services.terrain_analysis import run_terrain_analysis_pipeline
from .services.scene_understanding import analyze_scene_relationships, filter_objects_by_query
from .services.vision_2d import segment_and_detect_2d, track_sequential_frames

import sys
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))
from models.model_manager import list_model_registry  # noqa: E402

try:
    import torch
    TORCH_AVAILABLE = True
except Exception:
    TORCH_AVAILABLE = False


Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="TerraScan AI — LiDAR Spatial Intelligence API",
    version="1.0.0",
    description=(
        "FastAPI backend for LiDAR dataset management, WebSocket sensor streaming, "
        "3D object detection, terrain modeling (DEM/DSM/DTM), Open3D surface reconstruction, "
        "spatial measurements, and engineering report exports."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS if CORS_ORIGINS else ["*"],
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def global_exception_handler(_request: Request, exc: Exception):
    return JSONResponse(
        status_code=500,
        content={
            "detail": f"Internal server error: {str(exc)}",
            "error_type": type(exc).__name__,
        },
    )


# ---------------------------------------------------------------------------
# WebSocket Connection Manager for Live Scan Streaming
# ---------------------------------------------------------------------------
class ScanStreamManager:
    def __init__(self) -> None:
        self.active_connections: Dict[str, List[WebSocket]] = {}

    async def connect(self, session_id: str, websocket: WebSocket) -> None:
        await websocket.accept()
        self.active_connections.setdefault(session_id, []).append(websocket)

    def disconnect(self, session_id: str, websocket: WebSocket) -> None:
        conns = self.active_connections.get(session_id, [])
        if websocket in conns:
            conns.remove(websocket)
        if not conns and session_id in self.active_connections:
            del self.active_connections[session_id]

    async def broadcast(self, session_id: str, payload: dict) -> None:
        conns = list(self.active_connections.get(session_id, []))
        for ws in conns:
            try:
                await ws.send_json(payload)
            except Exception:
                self.disconnect(session_id, ws)


stream_manager = ScanStreamManager()


# ---------------------------------------------------------------------------
# Health & Diagnostics
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health_check(db: Session = Depends(get_db)):
    dataset_count = db.query(Dataset).count()
    return {
        "status": "ok",
        "app": "TerraScan AI LiDAR Backend",
        "database": "sqlite-connected",
        "open3d_available": OPEN3D_AVAILABLE,
        "torch_available": TORCH_AVAILABLE,
        "laspy_available": LASPY_AVAILABLE,
        "pye57_available": PYE57_AVAILABLE,
        "dataset_count": dataset_count,
    }


# ---------------------------------------------------------------------------
# Dataset Upload, Validation, CRUD, Preview & Download
# ---------------------------------------------------------------------------
@app.get("/api/datasets", response_model=List[DatasetOut])
def list_datasets(db: Session = Depends(get_db)):
    return db.query(Dataset).order_by(Dataset.created_at.desc()).all()


@app.get("/api/datasets/{dataset_id}", response_model=DatasetOut)
def get_dataset(dataset_id: str, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")
    return ds


@app.post("/api/datasets/upload", response_model=DatasetOut)
async def upload_dataset(
    file: UploadFile = File(...),
    name: Optional[str] = Form(None),
    db: Session = Depends(get_db),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename.")

    ext = Path(file.filename).suffix.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported format '{ext}'. Supported: {', '.join(sorted(SUPPORTED_EXTENSIONS))}.",
        )

    dataset_id = str(uuid.uuid4())
    safe_stem = Path(file.filename).stem[:80].strip() or "lidar_dataset"
    stored_path = UPLOADS_DIR / f"{dataset_id}{ext}"

    size_bytes = 0
    try:
        with open(stored_path, "wb") as out_f:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                size_bytes += len(chunk)
                if size_bytes > MAX_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail=f"File exceeds maximum limit of {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.",
                    )
                out_f.write(chunk)

        if size_bytes == 0:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")

        parsed = load_point_cloud(stored_path)
        bbox = compute_bounding_box(parsed.points)
    except HTTPException:
        if stored_path.exists():
            stored_path.unlink(missing_ok=True)
        raise
    except Exception as exc:
        if stored_path.exists():
            stored_path.unlink(missing_ok=True)
        raise HTTPException(
            status_code=422,
            detail=f"Failed to validate/parse point cloud '{file.filename}': {exc}",
        )

    ds = Dataset(
        id=dataset_id,
        name=(name.strip() if name and name.strip() else safe_stem),
        original_filename=file.filename,
        file_format=ext.lstrip("."),
        storage_path=str(stored_path),
        file_size_bytes=size_bytes,
        point_count=int(len(parsed.points)),
        has_colors=parsed.colors is not None,
        has_normals=parsed.normals is not None,
        has_intensity=parsed.intensities is not None,
        has_classification=parsed.classifications is not None,
        bounding_box=bbox,
        source_type="upload",
        status="ready",
    )
    db.add(ds)
    db.commit()
    db.refresh(ds)
    return ds


@app.post("/api/datasets/sample/{sample_key}", response_model=DatasetOut)
def create_sample_dataset(sample_key: str, db: Session = Depends(get_db)):
    if sample_key not in {"urban_terrain", "forest_canopy"}:
        raise HTTPException(status_code=400, detail="Unknown sample key.")

    dataset_id = str(uuid.uuid4())
    stored_path = UPLOADS_DIR / f"{dataset_id}.ply"
    title, parsed = generate_sample_lidar_ply(sample_key, stored_path)
    bbox = compute_bounding_box(parsed.points)

    ds = Dataset(
        id=dataset_id,
        name=title,
        original_filename=f"{sample_key}.ply",
        file_format="ply",
        storage_path=str(stored_path),
        file_size_bytes=stored_path.stat().st_size,
        point_count=int(len(parsed.points)),
        has_colors=parsed.colors is not None,
        has_normals=False,
        has_intensity=False,
        has_classification=False,
        bounding_box=bbox,
        source_type="sample_benchmark",
        status="ready",
    )
    db.add(ds)
    db.commit()
    db.refresh(ds)
    return ds


@app.patch("/api/datasets/{dataset_id}", response_model=DatasetOut)
def rename_dataset(
    dataset_id: str, payload: DatasetRename, db: Session = Depends(get_db)
):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")
    ds.name = payload.name.strip()
    ds.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(ds)
    return ds


@app.delete("/api/datasets/{dataset_id}")
def delete_dataset(dataset_id: str, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")

    file_path = Path(ds.storage_path)
    if file_path.exists():
        file_path.unlink(missing_ok=True)

    for rec in ds.reconstructions:
        mp = Path(rec.mesh_path)
        if mp.exists():
            mp.unlink(missing_ok=True)

    for rep in ds.reports:
        rp = Path(rep.file_path)
        if rp.exists():
            rp.unlink(missing_ok=True)

    db.delete(ds)
    db.commit()
    return {"deleted": True, "id": dataset_id}


@app.get("/api/datasets/{dataset_id}/points")
def get_dataset_points(
    dataset_id: str, max_points: int = 150000, db: Session = Depends(get_db)
):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")

    max_points = max(1000, min(max_points, 500000))
    parsed = load_point_cloud(Path(ds.storage_path))
    pts, cols, ints = subsample_for_preview(parsed, max_points=max_points)
    bbox = ds.bounding_box or compute_bounding_box(parsed.points)

    return {
        "dataset_id": ds.id,
        "total_points": int(len(parsed.points)),
        "sampled_points": int(len(pts)),
        "positions": pts.reshape(-1).round(4).tolist(),
        "colors": cols.reshape(-1).round(4).tolist() if cols is not None else None,
        "intensities": ints.round(4).tolist() if ints is not None else None,
        "bounding_box": bbox,
    }


@app.get("/api/datasets/{dataset_id}/download")
def download_dataset(dataset_id: str, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")
    file_path = Path(ds.storage_path)
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Dataset binary file is missing on disk.")
    return FileResponse(
        path=str(file_path),
        filename=ds.original_filename,
        media_type="application/octet-stream",
    )


# ---------------------------------------------------------------------------
# AI Object Detection
# ---------------------------------------------------------------------------
@app.post("/api/datasets/{dataset_id}/detect")
def detect_objects(
    dataset_id: str,
    payload: DetectRequest = DetectRequest(),
    db: Session = Depends(get_db),
):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")

    job = ProcessingJob(
        id=str(uuid.uuid4()),
        dataset_id=dataset_id,
        job_type="object_detection",
        status="running",
        parameters=payload.model_dump(),
    )
    db.add(job)
    db.commit()

    try:
        parsed = load_point_cloud(Path(ds.storage_path))
        result = run_object_detection_pipeline(
            parsed, dataset_id=dataset_id, use_neural_classifier=payload.use_neural_classifier
        )

        # Replace previous detected objects for this dataset to keep latest clean
        db.query(DetectedObject).filter(DetectedObject.dataset_id == dataset_id).delete()
        for obj in result["objects"]:
            db.add(
                DetectedObject(
                    id=obj["id"],
                    dataset_id=dataset_id,
                    job_id=job.id,
                    category=obj["category"],
                    classification_method=obj["classification_method"],
                    is_estimated=obj["is_estimated"],
                    confidence=obj["confidence"],
                    center=obj["center"],
                    dimensions=obj["dimensions"],
                    min_bounds=obj["min_bounds"],
                    max_bounds=obj["max_bounds"],
                    point_count=obj["point_count"],
                    label_note=obj["label_note"],
                )
            )

        job.status = "completed"
        job.completed_at = datetime.now(timezone.utc)
        db.commit()

        result["job_id"] = job.id
        result["created_at"] = job.completed_at.isoformat()
        return result
    except Exception as exc:
        job.status = "failed"
        job.error_message = str(exc)
        job.completed_at = datetime.now(timezone.utc)
        db.commit()
        raise HTTPException(status_code=500, detail=f"Object detection failed: {exc}")


@app.get("/api/datasets/{dataset_id}/detect")
def get_latest_object_detection(dataset_id: str, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")

    objs = (
        db.query(DetectedObject)
        .filter(DetectedObject.dataset_id == dataset_id)
        .all()
    )
    if not objs:
        return None

    category_counts: Dict[str, int] = {}
    for o in objs:
        category_counts[o.category] = category_counts.get(o.category, 0) + 1

    obj_list = [
        {
            "id": o.id,
            "dataset_id": o.dataset_id,
            "category": o.category,
            "classification_method": o.classification_method,
            "is_estimated": o.is_estimated,
            "status_tier": (
                "unknown"
                if "Unknown" in o.category
                else ("confirmed" if not o.is_estimated else ("probable" if o.confidence >= 0.78 else "uncertain"))
            ),
            "confidence": o.confidence,
            "center": o.center,
            "dimensions": o.dimensions,
            "min_bounds": o.min_bounds,
            "max_bounds": o.max_bounds,
            "point_count": o.point_count,
            "label_note": o.label_note,
        }
        for o in objs
    ]

    return {
        "dataset_id": dataset_id,
        "job_id": objs[0].job_id,
        "total_objects": len(objs),
        "category_counts": category_counts,
        "scene_understanding": analyze_scene_relationships(obj_list),
        "model_info": {
            "neural_model": "PointNetClusterClassifier (PyTorch)" if TORCH_AVAILABLE else "Unavailable",
            "geometric_pipeline": "Open3D RANSAC Ground Plane + DBSCAN 3D Clustering",
            "weights_loaded": any(o.classification_method == "hybrid" for o in objs),
            "note": "Stored detection results from SQLite.",
        },
        "objects": obj_list,
        "created_at": objs[0].created_at.isoformat(),
    }


# ---------------------------------------------------------------------------
# Terrain Analysis
# ---------------------------------------------------------------------------
@app.post("/api/datasets/{dataset_id}/terrain")
def analyze_terrain(
    dataset_id: str,
    payload: TerrainRequest = TerrainRequest(),
    db: Session = Depends(get_db),
):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")

    job = ProcessingJob(
        id=str(uuid.uuid4()),
        dataset_id=dataset_id,
        job_type="terrain_analysis",
        status="running",
        parameters=payload.model_dump(),
    )
    db.add(job)
    db.commit()

    try:
        parsed = load_point_cloud(Path(ds.storage_path))
        result = run_terrain_analysis_pipeline(parsed, grid_size=payload.grid_size)

        db.query(TerrainAnalysis).filter(TerrainAnalysis.dataset_id == dataset_id).delete()
        ter = TerrainAnalysis(
            id=str(uuid.uuid4()),
            dataset_id=dataset_id,
            job_id=job.id,
            dtm_supported=result["dtm_supported"],
            ground_point_ratio=result["ground_point_ratio"],
            elevation_stats=result["elevation_stats"],
            terrain_classes=result["terrain_classes"],
            grid_data=result["grid"],
        )
        db.add(ter)
        job.status = "completed"
        job.completed_at = datetime.now(timezone.utc)
        db.commit()

        return {
            "dataset_id": dataset_id,
            "job_id": job.id,
            **result,
            "created_at": job.completed_at.isoformat(),
        }
    except Exception as exc:
        job.status = "failed"
        job.error_message = str(exc)
        job.completed_at = datetime.now(timezone.utc)
        db.commit()
        raise HTTPException(status_code=500, detail=f"Terrain analysis failed: {exc}")


@app.get("/api/datasets/{dataset_id}/terrain")
def get_latest_terrain(dataset_id: str, db: Session = Depends(get_db)):
    ter = (
        db.query(TerrainAnalysis)
        .filter(TerrainAnalysis.dataset_id == dataset_id)
        .order_by(TerrainAnalysis.created_at.desc())
        .first()
    )
    if not ter:
        return None
    return {
        "dataset_id": ter.dataset_id,
        "job_id": ter.job_id,
        "dtm_supported": ter.dtm_supported,
        "ground_point_ratio": ter.ground_point_ratio,
        "elevation_stats": ter.elevation_stats,
        "terrain_classes": ter.terrain_classes,
        "grid": ter.grid_data,
        "created_at": ter.created_at.isoformat(),
    }


# ---------------------------------------------------------------------------
# 3D Environment Reconstruction
# ---------------------------------------------------------------------------
@app.post("/api/datasets/{dataset_id}/reconstruct")
def reconstruct_environment(
    dataset_id: str,
    payload: ReconstructRequest = ReconstructRequest(),
    db: Session = Depends(get_db),
):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")

    job = ProcessingJob(
        id=str(uuid.uuid4()),
        dataset_id=dataset_id,
        job_type="reconstruction",
        status="running",
        parameters=payload.model_dump(),
    )
    db.add(job)
    db.commit()

    rec_id = str(uuid.uuid4())
    mesh_path = MESHES_DIR / f"{rec_id}.ply"

    try:
        parsed = load_point_cloud(Path(ds.storage_path))
        result = run_reconstruction_pipeline(
            parsed,
            output_mesh_path=mesh_path,
            method=payload.method,
            depth=payload.depth,
        )

        # Clean old mesh files for dataset
        old_recs = db.query(Reconstruction).filter(Reconstruction.dataset_id == dataset_id).all()
        for old in old_recs:
            op = Path(old.mesh_path)
            if op.exists():
                op.unlink(missing_ok=True)
        db.query(Reconstruction).filter(Reconstruction.dataset_id == dataset_id).delete()

        rec = Reconstruction(
            id=rec_id,
            dataset_id=dataset_id,
            job_id=job.id,
            method=result["method"],
            vertex_count=result["vertex_count"],
            triangle_count=result["triangle_count"],
            surface_area_m2=result["surface_area_m2"],
            volume_estimate_m3=result["volume_estimate_m3"],
            is_watertight=result["is_watertight"],
            ground_point_count=result["ground_point_count"],
            building_footprint_count=result["building_footprint_count"],
            mesh_path=str(mesh_path),
            preview_payload=result["preview_payload"],
        )
        db.add(rec)
        job.status = "completed"
        job.completed_at = datetime.now(timezone.utc)
        db.commit()

        return {
            "dataset_id": dataset_id,
            "job_id": job.id,
            "method": rec.method,
            "vertex_count": rec.vertex_count,
            "triangle_count": rec.triangle_count,
            "surface_area_m2": rec.surface_area_m2,
            "volume_estimate_m3": rec.volume_estimate_m3,
            "is_watertight": rec.is_watertight,
            "ground_point_count": rec.ground_point_count,
            "building_footprint_count": rec.building_footprint_count,
            "mesh_url": f"/api/reconstructions/{rec.id}/mesh",
            "preview_vertices": result["preview_payload"]["vertices"],
            "preview_indices": result["preview_payload"]["indices"],
            "preview_normals": result["preview_payload"]["normals"],
            "created_at": job.completed_at.isoformat(),
        }
    except Exception as exc:
        if mesh_path.exists():
            mesh_path.unlink(missing_ok=True)
        job.status = "failed"
        job.error_message = str(exc)
        job.completed_at = datetime.now(timezone.utc)
        db.commit()
        raise HTTPException(status_code=500, detail=f"3D reconstruction failed: {exc}")


@app.get("/api/datasets/{dataset_id}/reconstruct")
def get_latest_reconstruction(dataset_id: str, db: Session = Depends(get_db)):
    rec = (
        db.query(Reconstruction)
        .filter(Reconstruction.dataset_id == dataset_id)
        .order_by(Reconstruction.created_at.desc())
        .first()
    )
    if not rec:
        return None
    pp = rec.preview_payload or {"vertices": [], "indices": [], "normals": []}
    return {
        "dataset_id": rec.dataset_id,
        "job_id": rec.job_id,
        "method": rec.method,
        "vertex_count": rec.vertex_count,
        "triangle_count": rec.triangle_count,
        "surface_area_m2": rec.surface_area_m2,
        "volume_estimate_m3": rec.volume_estimate_m3,
        "is_watertight": rec.is_watertight,
        "ground_point_count": rec.ground_point_count,
        "building_footprint_count": rec.building_footprint_count,
        "mesh_url": f"/api/reconstructions/{rec.id}/mesh",
        "preview_vertices": pp.get("vertices", []),
        "preview_indices": pp.get("indices", []),
        "preview_normals": pp.get("normals", []),
        "created_at": rec.created_at.isoformat(),
    }


@app.get("/api/reconstructions/{reconstruction_id}/mesh")
def download_reconstruction_mesh(reconstruction_id: str, db: Session = Depends(get_db)):
    rec = db.query(Reconstruction).filter(Reconstruction.id == reconstruction_id).first()
    if not rec or not Path(rec.mesh_path).exists():
        raise HTTPException(status_code=404, detail="Reconstructed mesh file not found.")
    return FileResponse(
        path=rec.mesh_path,
        filename=f"reconstructed_mesh_{rec.method}.ply",
        media_type="application/octet-stream",
    )


# ---------------------------------------------------------------------------
# Measurements
# ---------------------------------------------------------------------------
@app.get("/api/datasets/{dataset_id}/measurements", response_model=List[MeasurementOut])
def list_measurements(dataset_id: str, db: Session = Depends(get_db)):
    return (
        db.query(Measurement)
        .filter(Measurement.dataset_id == dataset_id)
        .order_by(Measurement.created_at.desc())
        .all()
    )


@app.post("/api/datasets/{dataset_id}/measurements", response_model=MeasurementOut)
def create_measurement(
    dataset_id: str, payload: MeasurementCreate, db: Session = Depends(get_db)
):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")

    try:
        value, unit, is_estimated = compute_measurement(
            payload.measurement_type, payload.points
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    m = Measurement(
        id=str(uuid.uuid4()),
        dataset_id=dataset_id,
        measurement_type=payload.measurement_type,
        label=payload.label.strip(),
        value=value,
        unit=unit,
        is_estimated=is_estimated,
        points=payload.points,
        notes=payload.notes,
    )
    db.add(m)
    db.commit()
    db.refresh(m)
    return m


@app.delete("/api/measurements/{measurement_id}")
def delete_measurement(measurement_id: str, db: Session = Depends(get_db)):
    m = db.query(Measurement).filter(Measurement.id == measurement_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Measurement not found.")
    db.delete(m)
    db.commit()
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Report Generation & Exports (JSON / CSV / PDF)
# ---------------------------------------------------------------------------
def _assemble_report(dataset_id: str, db: Session):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")
    objects = db.query(DetectedObject).filter(DetectedObject.dataset_id == dataset_id).all()
    terrain = (
        db.query(TerrainAnalysis)
        .filter(TerrainAnalysis.dataset_id == dataset_id)
        .order_by(TerrainAnalysis.created_at.desc())
        .first()
    )
    reconstruction = (
        db.query(Reconstruction)
        .filter(Reconstruction.dataset_id == dataset_id)
        .order_by(Reconstruction.created_at.desc())
        .first()
    )
    measurements = (
        db.query(Measurement)
        .filter(Measurement.dataset_id == dataset_id)
        .order_by(Measurement.created_at.desc())
        .all()
    )
    return ds, build_report_payload(ds, objects, terrain, reconstruction, measurements)


@app.get("/api/datasets/{dataset_id}/report/json")
def export_json_report(dataset_id: str, db: Session = Depends(get_db)):
    ds, payload = _assemble_report(dataset_id, db)
    out_path = EXPORTS_DIR / f"report_{dataset_id}_{uuid.uuid4().hex[:6]}.json"
    export_report_json(payload, out_path)
    db.add(
        AnalysisReport(
            id=str(uuid.uuid4()),
            dataset_id=dataset_id,
            report_format="json",
            file_path=str(out_path),
            summary_json={"point_count": ds.point_count},
        )
    )
    db.commit()
    return JSONResponse(content=payload)


@app.get("/api/datasets/{dataset_id}/report/csv")
def export_csv_report(dataset_id: str, db: Session = Depends(get_db)):
    ds, payload = _assemble_report(dataset_id, db)
    out_path = EXPORTS_DIR / f"report_{dataset_id}_{uuid.uuid4().hex[:6]}.csv"
    export_report_csv(payload, out_path)
    db.add(
        AnalysisReport(
            id=str(uuid.uuid4()),
            dataset_id=dataset_id,
            report_format="csv",
            file_path=str(out_path),
            summary_json={"point_count": ds.point_count},
        )
    )
    db.commit()
    return FileResponse(
        path=str(out_path),
        filename=f"{ds.name.replace(' ', '_')}_lidar_report.csv",
        media_type="text/csv",
    )


@app.get("/api/datasets/{dataset_id}/report/pdf")
def export_pdf_report(dataset_id: str, db: Session = Depends(get_db)):
    ds, payload = _assemble_report(dataset_id, db)
    out_path = EXPORTS_DIR / f"report_{dataset_id}_{uuid.uuid4().hex[:6]}.pdf"
    export_report_pdf(payload, out_path)
    db.add(
        AnalysisReport(
            id=str(uuid.uuid4()),
            dataset_id=dataset_id,
            report_format="pdf",
            file_path=str(out_path),
            summary_json={"point_count": ds.point_count},
        )
    )
    db.commit()
    return FileResponse(
        path=str(out_path),
        filename=f"{ds.name.replace(' ', '_')}_lidar_report.pdf",
        media_type="application/pdf",
    )


# ---------------------------------------------------------------------------
# Live LiDAR Scan Sessions, Sensor Ingestion & WebSocket Streaming
# ---------------------------------------------------------------------------
@app.get("/api/scans", response_model=List[ScanSessionOut])
def list_scan_sessions(db: Session = Depends(get_db)):
    return db.query(ScanSession).order_by(ScanSession.created_at.desc()).all()


@app.post("/api/scans", response_model=ScanSessionOut)
def create_scan_session(payload: ScanSessionCreate, db: Session = Depends(get_db)):
    session_id = str(uuid.uuid4())
    stream_file = UPLOADS_DIR / f"scan_{session_id}.xyz"
    stream_file.write_text("", encoding="utf-8")

    s = ScanSession(
        id=session_id,
        session_name=payload.session_name.strip(),
        sensor_type=payload.sensor_type.strip(),
        integration_pathway=payload.integration_pathway.strip(),
        status="idle",
        point_count=0,
        duration_seconds=0.0,
        stream_file_path=str(stream_file),
    )
    db.add(s)
    db.commit()
    db.refresh(s)
    return s


@app.post("/api/scans/{session_id}/control", response_model=ScanSessionOut)
async def control_scan_session(
    session_id: str, payload: ScanControlRequest, db: Session = Depends(get_db)
):
    s = db.query(ScanSession).filter(ScanSession.id == session_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Scan session not found.")

    action_map = {
        "start": "scanning",
        "pause": "paused",
        "resume": "scanning",
        "stop": "stopped",
    }
    s.status = action_map[payload.action]
    s.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(s)

    await stream_manager.broadcast(
        session_id,
        {
            "type": "status",
            "status": s.status,
            "point_count": s.point_count,
            "duration_seconds": s.duration_seconds,
        },
    )
    return s


@app.post("/api/scans/{session_id}/ingest")
async def ingest_sensor_points(
    session_id: str, payload: ScanIngestPoints, db: Session = Depends(get_db)
):
    """
    REST ingestion endpoint for native iOS ARKit/RoomPlan apps, Android ARCore Depth API apps,
    or external hardware LiDAR SDK bridges (e.g., Ouster, Livox, Velodyne, Hokuyo).
    """
    s = db.query(ScanSession).filter(ScanSession.id == session_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Scan session not found.")
    if s.status not in {"scanning", "idle"}:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot ingest points while scan session is '{s.status}'.",
        )

    if s.status == "idle":
        s.status = "scanning"

    stream_path = Path(s.stream_file_path) if s.stream_file_path else (UPLOADS_DIR / f"scan_{session_id}.xyz")
    flat_xyz: List[float] = []
    lines: List[str] = []
    for pt in payload.points:
        if len(pt) < 3:
            continue
        x, y, z = float(pt[0]), float(pt[1]), float(pt[2])
        flat_xyz.extend([round(x, 4), round(y, 4), round(z, 4)])
        if len(pt) >= 6:
            lines.append(f"{x:.4f} {y:.4f} {z:.4f} {float(pt[3]):.4f} {float(pt[4]):.4f} {float(pt[5]):.4f}\n")
        else:
            lines.append(f"{x:.4f} {y:.4f} {z:.4f}\n")

    if not lines:
        raise HTTPException(status_code=400, detail="No valid [x, y, z] points provided.")

    with open(stream_path, "a", encoding="utf-8") as f:
        f.writelines(lines)

    s.point_count += len(lines)
    s.updated_at = datetime.now(timezone.utc)
    db.commit()

    await stream_manager.broadcast(
        session_id,
        {
            "type": "points",
            "points": flat_xyz,
            "total_points": s.point_count,
            "status": s.status,
        },
    )
    return {"ingested": len(lines), "total_points": s.point_count, "status": s.status}


@app.post("/api/scans/{session_id}/finalize", response_model=DatasetOut)
def finalize_scan_to_dataset(
    session_id: str,
    payload: ScanFinalizeRequest = ScanFinalizeRequest(),
    db: Session = Depends(get_db),
):
    s = db.query(ScanSession).filter(ScanSession.id == session_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Scan session not found.")

    stream_path = Path(s.stream_file_path) if s.stream_file_path else None
    if not stream_path or not stream_path.exists() or s.point_count == 0:
        raise HTTPException(
            status_code=400,
            detail="No LiDAR points have been streamed into this scan session yet.",
        )

    parsed = load_point_cloud(stream_path)
    dataset_id = str(uuid.uuid4())
    ply_path = UPLOADS_DIR / f"{dataset_id}.ply"
    save_points_as_ply(ply_path, parsed.points, parsed.colors)
    bbox = compute_bounding_box(parsed.points)

    ds = Dataset(
        id=dataset_id,
        name=(payload.name.strip() if payload.name and payload.name.strip() else s.session_name),
        original_filename=f"{s.session_name.replace(' ', '_')}.ply",
        file_format="ply",
        storage_path=str(ply_path),
        file_size_bytes=ply_path.stat().st_size,
        point_count=int(len(parsed.points)),
        has_colors=parsed.colors is not None,
        has_normals=False,
        has_intensity=False,
        has_classification=False,
        bounding_box=bbox,
        source_type=f"live_scan:{s.integration_pathway}",
        status="ready",
    )
    db.add(ds)
    s.status = "stopped"
    s.dataset_id = dataset_id
    db.commit()
    db.refresh(ds)
    return ds


@app.websocket("/ws/scans/{session_id}")
async def scan_websocket(websocket: WebSocket, session_id: str):
    await stream_manager.connect(session_id, websocket)
    try:
        while True:
            raw = await websocket.receive_text()
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                await websocket.send_json({"type": "error", "detail": "Invalid JSON message."})
                continue

            msg_type = msg.get("type")
            if msg_type == "ping":
                await websocket.send_json({"type": "pong"})
            elif msg_type == "points" and isinstance(msg.get("points"), list):
                # Allow direct sensor WebSocket producers to stream into the session
                from .database import SessionLocal
                db = SessionLocal()
                try:
                    s = db.query(ScanSession).filter(ScanSession.id == session_id).first()
                    if s and s.status in {"scanning", "idle"}:
                        if s.status == "idle":
                            s.status = "scanning"
                        stream_path = Path(s.stream_file_path) if s.stream_file_path else (UPLOADS_DIR / f"scan_{session_id}.xyz")
                        flat_xyz: List[float] = []
                        lines: List[str] = []
                        for pt in msg["points"]:
                            if isinstance(pt, (list, tuple)) and len(pt) >= 3:
                                x, y, z = float(pt[0]), float(pt[1]), float(pt[2])
                                flat_xyz.extend([round(x, 4), round(y, 4), round(z, 4)])
                                lines.append(f"{x:.4f} {y:.4f} {z:.4f}\n")
                        if lines:
                            with open(stream_path, "a", encoding="utf-8") as f:
                                f.writelines(lines)
                            s.point_count += len(lines)
                            db.commit()
                            await stream_manager.broadcast(
                                session_id,
                                {
                                    "type": "points",
                                    "points": flat_xyz,
                                    "total_points": s.point_count,
                                    "status": s.status,
                                },
                            )
                finally:
                    db.close()
    except WebSocketDisconnect:
        stream_manager.disconnect(session_id, websocket)


# ---------------------------------------------------------------------------
# AI Model Management, Open-Vocabulary NL Search, Unknown Classification, 2D Vision & Tracking
# ---------------------------------------------------------------------------
@app.get("/api/models")
def get_models_status():
    return list_model_registry(MODELS_DIR, WEIGHTS_DIR)


@app.post("/api/datasets/{dataset_id}/query")
def query_detected_objects(
    dataset_id: str,
    payload: Dict[str, str],
    db: Session = Depends(get_db),
):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")

    query_text = (payload.get("query") or "").strip()
    if not query_text:
        raise HTTPException(status_code=400, detail="Query text is required.")

    objs = db.query(DetectedObject).filter(DetectedObject.dataset_id == dataset_id).all()
    if not objs:
        raise HTTPException(
            status_code=400,
            detail="Run Object Detection on this dataset first before querying.",
        )

    obj_dicts = [
        {
            "id": o.id,
            "category": o.category,
            "confidence": o.confidence,
            "center": o.center,
            "dimensions": o.dimensions,
            "min_bounds": o.min_bounds,
            "max_bounds": o.max_bounds,
            "status_tier": "unknown" if "Unknown" in o.category else ("confirmed" if not o.is_estimated else "probable"),
            "mean_rgb": None,
        }
        for o in objs
    ]
    return filter_objects_by_query(obj_dicts, query_text, has_colors=ds.has_colors)


@app.patch("/api/objects/{object_id}/classify")
def classify_unknown_object(
    object_id: str,
    payload: Dict[str, str],
    db: Session = Depends(get_db),
):
    obj = db.query(DetectedObject).filter(DetectedObject.id == object_id).first()
    if not obj:
        raise HTTPException(status_code=404, detail="Detected object not found.")
    new_category = (payload.get("category") or "").strip()
    if not new_category:
        raise HTTPException(status_code=400, detail="Category name is required.")

    obj.category = new_category
    obj.classification_method = "manual_user_classification"
    obj.is_estimated = False
    obj.confidence = 1.0
    obj.label_note = (payload.get("notes") or "Manually classified by user").strip()
    db.commit()
    db.refresh(obj)
    return {
        "id": obj.id,
        "dataset_id": obj.dataset_id,
        "category": obj.category,
        "classification_method": obj.classification_method,
        "is_estimated": obj.is_estimated,
        "confidence": obj.confidence,
        "label_note": obj.label_note,
    }


@app.post("/api/vision/segment")
async def vision_segment_2d(
    file: UploadFile = File(...),
    prompts: str = Form("vehicle, tree, building, person, obstacle"),
    confidence: float = Form(0.15),
):
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty image file.")
    prompt_list = [p.strip() for p in prompts.split(",") if p.strip()]
    try:
        return segment_and_detect_2d(raw, prompt_list, confidence_threshold=confidence)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"2D segmentation failed: {exc}")


@app.post("/api/tracking/analyze")
def analyze_object_tracking(payload: Dict[str, Any]):
    frames = payload.get("frames")
    if not isinstance(frames, list):
        raise HTTPException(status_code=400, detail="Payload must include a 'frames' list.")
    try:
        return track_sequential_frames(frames)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
