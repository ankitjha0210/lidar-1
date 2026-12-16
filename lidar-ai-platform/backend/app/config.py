from pathlib import Path
import os

BASE_DIR = Path(__file__).resolve().parent.parent.parent  # lidar-ai-platform/
BACKEND_DIR = BASE_DIR / "backend"
DATA_DIR = Path(os.getenv("DATA_DIR", str(BASE_DIR / "data"))).resolve()
UPLOADS_DIR = DATA_DIR / "uploads"
EXPORTS_DIR = DATA_DIR / "exports"
MESHES_DIR = DATA_DIR / "meshes"
MODELS_DIR = Path(os.getenv("MODELS_DIR", str(BASE_DIR / "models"))).resolve()
WEIGHTS_DIR = MODELS_DIR / "weights"

for d in (DATA_DIR, UPLOADS_DIR, EXPORTS_DIR, MESHES_DIR, MODELS_DIR, WEIGHTS_DIR):
    d.mkdir(parents=True, exist_ok=True)

DEFAULT_DB_PATH = (DATA_DIR / "lidar_platform.db").as_posix()
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{DEFAULT_DB_PATH}")

MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", "500"))
MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024

CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000",
    ).split(",")
    if origin.strip()
]

SUPPORTED_EXTENSIONS = {".ply", ".las", ".laz", ".xyz", ".pcd", ".e57"}
