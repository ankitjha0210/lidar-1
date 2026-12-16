from datetime import datetime, timezone
import uuid
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import relationship

from .database import Base


def utcnow():
    return datetime.now(timezone.utc)


def new_uuid():
    return str(uuid.uuid4())


class Dataset(Base):
    __tablename__ = "datasets"

    id = Column(String(36), primary_key=True, default=new_uuid)
    name = Column(String(255), nullable=False)
    original_filename = Column(String(255), nullable=False)
    file_format = Column(String(20), nullable=False)
    storage_path = Column(Text, nullable=False)
    file_size_bytes = Column(Integer, nullable=False, default=0)
    point_count = Column(Integer, nullable=False, default=0)
    has_colors = Column(Boolean, nullable=False, default=False)
    has_normals = Column(Boolean, nullable=False, default=False)
    has_intensity = Column(Boolean, nullable=False, default=False)
    has_classification = Column(Boolean, nullable=False, default=False)
    bounding_box = Column(JSON, nullable=True)
    source_type = Column(String(50), nullable=False, default="upload")
    status = Column(String(40), nullable=False, default="ready")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    jobs = relationship("ProcessingJob", back_populates="dataset", cascade="all, delete-orphan")
    detected_objects = relationship("DetectedObject", back_populates="dataset", cascade="all, delete-orphan")
    terrain_analyses = relationship("TerrainAnalysis", back_populates="dataset", cascade="all, delete-orphan")
    reconstructions = relationship("Reconstruction", back_populates="dataset", cascade="all, delete-orphan")
    measurements = relationship("Measurement", back_populates="dataset", cascade="all, delete-orphan")
    reports = relationship("AnalysisReport", back_populates="dataset", cascade="all, delete-orphan")


class ScanSession(Base):
    __tablename__ = "scan_sessions"

    id = Column(String(36), primary_key=True, default=new_uuid)
    session_name = Column(String(255), nullable=False)
    sensor_type = Column(String(100), nullable=False)
    integration_pathway = Column(String(100), nullable=False)
    status = Column(String(30), nullable=False, default="idle")
    point_count = Column(Integer, nullable=False, default=0)
    duration_seconds = Column(Float, nullable=False, default=0.0)
    stream_file_path = Column(Text, nullable=True)
    dataset_id = Column(String(36), ForeignKey("datasets.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ProcessingJob(Base):
    __tablename__ = "processing_jobs"

    id = Column(String(36), primary_key=True, default=new_uuid)
    dataset_id = Column(String(36), ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False)
    job_type = Column(String(60), nullable=False)
    status = Column(String(30), nullable=False, default="completed")
    parameters = Column(JSON, nullable=True)
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    completed_at = Column(DateTime(timezone=True), nullable=True)

    dataset = relationship("Dataset", back_populates="jobs")


class DetectedObject(Base):
    __tablename__ = "detected_objects"

    id = Column(String(36), primary_key=True, default=new_uuid)
    dataset_id = Column(String(36), ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False)
    job_id = Column(String(36), nullable=False)
    category = Column(String(80), nullable=False)
    classification_method = Column(String(60), nullable=False)
    is_estimated = Column(Boolean, nullable=False, default=True)
    confidence = Column(Float, nullable=False, default=0.0)
    center = Column(JSON, nullable=False)
    dimensions = Column(JSON, nullable=False)
    min_bounds = Column(JSON, nullable=False)
    max_bounds = Column(JSON, nullable=False)
    point_count = Column(Integer, nullable=False, default=0)
    label_note = Column(Text, nullable=False, default="")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    dataset = relationship("Dataset", back_populates="detected_objects")


class TerrainAnalysis(Base):
    __tablename__ = "terrain_analyses"

    id = Column(String(36), primary_key=True, default=new_uuid)
    dataset_id = Column(String(36), ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False)
    job_id = Column(String(36), nullable=False)
    dtm_supported = Column(Boolean, nullable=False, default=False)
    ground_point_ratio = Column(Float, nullable=False, default=0.0)
    elevation_stats = Column(JSON, nullable=False)
    terrain_classes = Column(JSON, nullable=False)
    grid_data = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    dataset = relationship("Dataset", back_populates="terrain_analyses")


class Reconstruction(Base):
    __tablename__ = "reconstructions"

    id = Column(String(36), primary_key=True, default=new_uuid)
    dataset_id = Column(String(36), ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False)
    job_id = Column(String(36), nullable=False)
    method = Column(String(60), nullable=False)
    vertex_count = Column(Integer, nullable=False, default=0)
    triangle_count = Column(Integer, nullable=False, default=0)
    surface_area_m2 = Column(Float, nullable=False, default=0.0)
    volume_estimate_m3 = Column(Float, nullable=True)
    is_watertight = Column(Boolean, nullable=False, default=False)
    ground_point_count = Column(Integer, nullable=False, default=0)
    building_footprint_count = Column(Integer, nullable=False, default=0)
    mesh_path = Column(Text, nullable=False)
    preview_payload = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    dataset = relationship("Dataset", back_populates="reconstructions")


class Measurement(Base):
    __tablename__ = "measurements"

    id = Column(String(36), primary_key=True, default=new_uuid)
    dataset_id = Column(String(36), ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False)
    measurement_type = Column(String(40), nullable=False)
    label = Column(String(255), nullable=False)
    value = Column(Float, nullable=False)
    unit = Column(String(30), nullable=False)
    is_estimated = Column(Boolean, nullable=False, default=False)
    points = Column(JSON, nullable=False)
    notes = Column(Text, nullable=False, default="")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    dataset = relationship("Dataset", back_populates="measurements")


class AnalysisReport(Base):
    __tablename__ = "analysis_reports"

    id = Column(String(36), primary_key=True, default=new_uuid)
    dataset_id = Column(String(36), ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False)
    report_format = Column(String(20), nullable=False)
    file_path = Column(Text, nullable=False)
    summary_json = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    dataset = relationship("Dataset", back_populates="reports")
