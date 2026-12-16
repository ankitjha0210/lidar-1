from pathlib import Path
import json
import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_health_and_dataset_lifecycle(client: TestClient):
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["open3d_available"] is True

    # Generate sample urban dataset
    r_sample = client.post("/api/datasets/sample/urban_terrain")
    assert r_sample.status_code == 200
    ds = r_sample.json()
    ds_id = ds["id"]
    assert ds["point_count"] > 10000
    assert ds["bounding_box"] is not None

    # Rename dataset
    r_ren = client.patch(f"/api/datasets/{ds_id}", json={"name": "Test Urban Survey"})
    assert r_ren.status_code == 200
    assert r_ren.json()["name"] == "Test Urban Survey"

    # Fetch preview points
    r_pts = client.get(f"/api/datasets/{ds_id}/points?max_points=5000")
    assert r_pts.status_code == 200
    pts_data = r_pts.json()
    assert pts_data["sampled_points"] == 5000
    assert len(pts_data["positions"]) == 5000 * 3

    # Object Detection
    r_det = client.post(f"/api/datasets/{ds_id}/detect", json={"use_neural_classifier": True})
    assert r_det.status_code == 200
    det = r_det.json()
    assert det["total_objects"] >= 3
    assert "Building" in det["category_counts"] or "Tree" in det["category_counts"]

    # Terrain Analysis
    r_ter = client.post(f"/api/datasets/{ds_id}/terrain", json={"grid_size": 32})
    assert r_ter.status_code == 200
    ter = r_ter.json()
    assert ter["elevation_stats"]["relief_m"] > 1.0
    assert len(ter["grid"]["dem"]) == 32

    # 3D Reconstruction
    r_rec = client.post(
        f"/api/datasets/{ds_id}/reconstruct",
        json={"method": "poisson", "depth": 6},
    )
    assert r_rec.status_code == 200
    rec = r_rec.json()
    assert rec["triangle_count"] > 100
    assert rec["surface_area_m2"] > 0

    # Measurements
    r_m = client.post(
        f"/api/datasets/{ds_id}/measurements",
        json={
            "measurement_type": "distance",
            "label": "Road Width",
            "points": [[0.0, -5.0, 0.0], [0.0, 5.0, 0.0]],
        },
    )
    assert r_m.status_code == 200
    assert abs(r_m.json()["value"] - 10.0) < 0.01

    # Exports: JSON, CSV, PDF
    r_json = client.get(f"/api/datasets/{ds_id}/report/json")
    assert r_json.status_code == 200
    assert r_json.json()["dataset"]["name"] == "Test Urban Survey"

    r_csv = client.get(f"/api/datasets/{ds_id}/report/csv")
    assert r_csv.status_code == 200
    assert "Test Urban Survey" in r_csv.text

    r_pdf = client.get(f"/api/datasets/{ds_id}/report/pdf")
    assert r_pdf.status_code == 200
    assert r_pdf.content.startswith(b"%PDF")

    # Delete cleanup
    r_del = client.delete(f"/api/datasets/{ds_id}")
    assert r_del.status_code == 200
    assert r_del.json()["deleted"] is True


def test_xyz_upload_validation_and_live_scan_ingestion(client: TestClient):
    # Upload invalid extension
    r_bad = client.post(
        "/api/datasets/upload",
        files={"file": ("bad.txt", b"1 2 3\n", "text/plain")},
    )
    assert r_bad.status_code == 400

    # Upload valid XYZ
    xyz_bytes = b"0 0 0\n1 0 0\n1 1 0\n0 1 0\n0.5 0.5 2.0\n"
    r_ok = client.post(
        "/api/datasets/upload",
        files={"file": ("mini.xyz", xyz_bytes, "text/plain")},
    )
    assert r_ok.status_code == 200
    mini_id = r_ok.json()["id"]
    assert r_ok.json()["point_count"] == 5
    client.delete(f"/api/datasets/{mini_id}")

    # Live Scan Session + Ingestion + Finalize
    r_scan = client.post(
        "/api/scans",
        json={
            "session_name": "ARKit Field Bridge",
            "sensor_type": "Apple LiDAR Scanner",
            "integration_pathway": "arkit_bridge",
        },
    )
    assert r_scan.status_code == 200
    sid = r_scan.json()["id"]

    assert client.post(f"/api/scans/{sid}/control", json={"action": "start"}).json()["status"] == "scanning"
    r_ing = client.post(
        f"/api/scans/{sid}/ingest",
        json={"points": [[0.0, 0.0, 0.0], [1.0, 2.0, 0.5], [2.0, 1.0, 1.2]]},
    )
    assert r_ing.status_code == 200
    assert r_ing.json()["total_points"] == 3

    r_fin = client.post(f"/api/scans/{sid}/finalize", json={"name": "Finalized Scan"})
    assert r_fin.status_code == 200
    fin_id = r_fin.json()["id"]
    assert r_fin.json()["point_count"] == 3

    # Verify DB persistence via a fresh TestClient & SQLAlchemy SessionLocal query
    from app.database import SessionLocal
    from app.models import Dataset

    with SessionLocal() as fresh_db:
        row = fresh_db.query(Dataset).filter(Dataset.id == fin_id).first()
        assert row is not None
        assert row.name == "Finalized Scan"
        assert row.point_count == 3

    client.delete(f"/api/datasets/{fin_id}")
