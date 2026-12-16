# Native Mobile & External Hardware LiDAR Integration Guide

Standard desktop and mobile web browsers cannot directly read raw Apple LiDAR or vendor laser-scanner hardware buffers. TerraScan AI provides dedicated REST and WebSocket ingestion endpoints so native companion apps and external SDK drivers can stream real metric 3D point clouds directly into the dashboard.

---

## 1. Apple iOS / iPadOS (ARKit & RoomPlan)

On iPhone Pro / iPad Pro devices with a hardware LiDAR Scanner:
1. Create a Scan Session in the **Live LiDAR Scanning** tab and copy the `session_id`.
2. In your Swift ARKit (`ARFrame.sceneDepth`) or RoomPlan app, sample world-space 3D vertices `[x, y, z]` and stream them via `URLSessionWebSocketTask` or HTTP `POST`:

```swift
// Example Swift payload sent to ws://<HOST>:8000/ws/scans/<SESSION_ID>
let payload: [String: Any] = [
    "type": "points",
    "points": sampledWorldVertices // [[Double]] e.g. [[0.42, -1.10, 0.85], ...]
]
let jsonData = try JSONSerialization.data(withJSONObject: payload)
let message = URLSessionWebSocketTask.Message.string(String(data: jsonData, encoding: .utf8)!)
webSocketTask.send(message) { error in
    if let error = error { print("LiDAR stream error:", error) }
}
```

---

## 2. Android (ARCore Depth API)

On ARCore Depth-supported Android devices:
1. Acquire the 16-bit depth image via `frame.acquireDepthImage16Bits()` (or `acquireRawDepthImage16Bits()`).
2. Unproject pixel `(u, v, depthMeters)` using camera intrinsics into world coordinates `[x, y, z]`.
3. POST batches to `http://<HOST>:8000/api/scans/<SESSION_ID>/ingest`:

```kotlin
// JSON Body for POST /api/scans/<SESSION_ID>/ingest
// { "points": [[x1, y1, z1], [x2, y2, z2], ...] }
```

---

## 3. External Hardware LiDAR SDKs (Ouster, Livox, Velodyne, Hokuyo, ROS2)

Use the Python bridge snippet below inside your sensor SDK or ROS2 node to stream live `PointCloud2` / SDK packets into TerraScan AI:

```python
import requests

SESSION_ID = "<YOUR_SESSION_ID>"
ENDPOINT = f"http://127.0.0.1:8000/api/scans/{SESSION_ID}/ingest"

def forward_lidar_packet(xyz_points):
    # xyz_points: list of [x, y, z] floats in meters
    resp = requests.post(ENDPOINT, json={"points": xyz_points}, timeout=5)
    resp.raise_for_status()
```

Once finished, click **Finalize Stream & Save as Dataset** in the dashboard (or call `POST /api/scans/{session_id}/finalize`) to persist the captured scan as a `.ply` dataset for 3D visualization, object detection, terrain analysis, and reconstruction.
