from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple
from pydantic import BaseModel, ConfigDict, Field


class BoundingBox3D(BaseModel):
    min_x: float
    min_y: float
    min_z: float
    max_x: float
    max_y: float
    max_z: float
    size_x: float
    size_y: float
    size_z: float
    center: Tuple[float, float, float]


class DatasetOut(BaseModel):
    id: str
    name: str
    original_filename: str
    file_format: str
    file_size_bytes: int
    point_count: int
    has_colors: bool
    has_normals: bool
    has_intensity: bool
    has_classification: bool
    bounding_box: Optional[Dict[str, Any]] = None
    source_type: str
    status: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class DatasetRename(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)


class DetectRequest(BaseModel):
    use_neural_classifier: bool = True


class TerrainRequest(BaseModel):
    grid_size: int = Field(64, ge=16, le=128)


class ReconstructRequest(BaseModel):
    method: str = Field("poisson", pattern="^(poisson|ball_pivoting|alpha_shape)$")
    depth: int = Field(7, ge=5, le=9)


class MeasurementCreate(BaseModel):
    measurement_type: str = Field(
        ..., pattern="^(distance|height|area|volume|coordinate|bbox)$"
    )
    label: str = Field(..., min_length=1, max_length=255)
    points: List[List[float]] = Field(..., min_length=1)
    notes: str = ""


class MeasurementOut(BaseModel):
    id: str
    dataset_id: str
    measurement_type: str
    label: str
    value: float
    unit: str
    is_estimated: bool
    points: List[List[float]]
    notes: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ScanSessionCreate(BaseModel):
    session_name: str = Field(..., min_length=1, max_length=255)
    sensor_type: str = Field(..., min_length=1, max_length=100)
    integration_pathway: str = Field(..., min_length=1, max_length=100)


class ScanControlRequest(BaseModel):
    action: str = Field(..., pattern="^(start|pause|resume|stop)$")


class ScanFinalizeRequest(BaseModel):
    name: Optional[str] = None


class ScanIngestPoints(BaseModel):
    points: List[List[float]] = Field(..., min_length=1, description="List of [x,y,z] or [x,y,z,r,g,b]")
    sensor_timestamp: Optional[float] = None


class ScanSessionOut(BaseModel):
    id: str
    session_name: str
    sensor_type: str
    integration_pathway: str
    status: str
    point_count: int
    duration_seconds: float
    dataset_id: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)
