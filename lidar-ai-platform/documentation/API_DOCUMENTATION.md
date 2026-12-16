# TerraScan AI — REST & WebSocket API Documentation

Base URL: `http://127.0.0.1:8000`  
Interactive OpenAPI / Swagger UI: `http://127.0.0.1:8000/docs`

---

## 1. Health & Diagnostics
- `GET /api/health` — Returns backend status, SQLite connectivity, and availability of `open3d`, `torch`, `laspy`, and `pye57`.

## 2. Dataset Management
- `GET /api/datasets` — List all stored datasets ordered by newest first.
- `GET /api/datasets/{dataset_id}` — Fetch metadata and bounding box for a single dataset.
- `POST /api/datasets/upload` — Multipart upload (`file`, optional `name`). Validates `.ply`, `.las`, `.laz`, `.xyz`, `.pcd`, `.e57` and stores metadata in SQLite.
- `POST /api/datasets/sample/{sample_key}` — Generates `urban_terrain` or `forest_canopy` benchmark `.ply` LiDAR datasets.
- `PATCH /api/datasets/{dataset_id}` — Rename a dataset (`{"name": "New Name"}`).
- `DELETE /api/datasets/{dataset_id}` — Delete dataset record and associated files.
- `GET /api/datasets/{dataset_id}/points?max_points=150000` — Returns subsampled `[x,y,z,...]` arrays, optional RGB/intensity, and bounding box for WebGL rendering.
- `GET /api/datasets/{dataset_id}/download` — Downloads the original point cloud binary/text file.

## 3. AI Object Detection
- `POST /api/datasets/{dataset_id}/detect` — Runs Open3D RANSAC ground segmentation + DBSCAN 3D clustering + `HybridClusterClassifier`. Body: `{"use_neural_classifier": true}`.
- `GET /api/datasets/{dataset_id}/detect` — Retrieves latest persisted object detection results.

## 4. Terrain Analysis
- `POST /api/datasets/{dataset_id}/terrain` — Generates DEM, DSM, DTM (if ground points support it), slope, aspect, hillshade, terrain classes, and contour segments. Body: `{"grid_size": 64}`.
- `GET /api/datasets/{dataset_id}/terrain` — Retrieves latest persisted terrain rasters and statistics.

## 5. 3D Reconstruction
- `POST /api/datasets/{dataset_id}/reconstruct` — Runs Open3D `poisson`, `ball_pivoting`, or `alpha_shape` mesh reconstruction. Body: `{"method": "poisson", "depth": 7}`.
- `GET /api/datasets/{dataset_id}/reconstruct` — Retrieves latest reconstruction metrics and decimated mesh preview.
- `GET /api/reconstructions/{reconstruction_id}/mesh` — Downloads reconstructed `.ply` triangle mesh.

## 6. Spatial Measurements
- `GET /api/datasets/{dataset_id}/measurements` — List saved measurements for a dataset.
- `POST /api/datasets/{dataset_id}/measurements` — Compute and store `distance`, `height`, `area`, `volume`, `coordinate`, or `bbox` measurements.
- `DELETE /api/measurements/{measurement_id}` — Delete a measurement record.

## 7. Engineering Reports
- `GET /api/datasets/{dataset_id}/report/json` — Assembles and exports structured JSON report.
- `GET /api/datasets/{dataset_id}/report/csv` — Downloads CSV summary report.
- `GET /api/datasets/{dataset_id}/report/pdf` — Generates and downloads formatted PDF report via ReportLab.

## 8. Live LiDAR Scanning & Streaming
- `GET /api/scans` — List scan sessions.
- `POST /api/scans` — Create scan session (`session_name`, `sensor_type`, `integration_pathway`).
- `POST /api/scans/{session_id}/control` — Control session state (`start`, `pause`, `resume`, `stop`).
- `POST /api/scans/{session_id}/ingest` — Ingest `[x, y, z]` or `[x, y, z, r, g, b]` point batches from mobile companion apps or external hardware SDKs and broadcast over WebSocket.
- `POST /api/scans/{session_id}/finalize` — Save captured stream into a persistent `.ply` `Dataset`.
- `WS /ws/scans/{session_id}` — Real-time bidirectional WebSocket for streaming incoming point batches and receiving live telemetry.
