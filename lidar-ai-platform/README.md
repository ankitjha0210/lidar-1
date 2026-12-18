# TerraScan AI — LiDAR Scanning, 3D Visualization, Object Detection & Terrain Analysis Platform

TerraScan AI is a full-stack spatial intelligence platform built with **Next.js (TypeScript, Tailwind CSS, Three.js / React Three Fiber)**, **FastAPI (Python, WebSockets, SQLAlchemy, SQLite)**, **Open3D**, **SciPy**, and **PyTorch**.

---

## Project Structure

```text
lidar-ai-platform/
├── frontend/                   # Next.js 14 + React + TypeScript + Three.js dashboard
├── backend/                    # FastAPI + SQLAlchemy + Open3D + SciPy + ReportLab API
│   └── tests/                  # Pytest API & pipeline integration suite
├── data/                       # SQLite DB, uploaded point clouds, exported reports, meshes
├── models/                     # PyTorch PointNet cluster classifier & weights directory
├── documentation/              # API reference & native mobile/hardware bridge guides
├── .env.example                # Environment variable template
├── .gitignore
└── README.md
```

---

## Core Capabilities

1. **Engineering Dashboard (10 Modules)**: Overview, Live LiDAR Scanning, 3D Point Cloud Viewer, Dataset Management, AI Object Detection, Terrain Analysis, 3D Reconstruction, Measurement Tools, Reports, and Settings (Dark & Light modes).
2. **Dataset Upload & Management**: Upload, validate, rename, download, delete, and inspect `.ply`, `.las`, `.laz`, `.xyz`, `.pcd`, and `.e57` (validated) files with SQLite persistence. Includes built-in Urban Corridor and Forest Canopy sample LiDAR generators.
3. **Interactive 3D Point Cloud Viewer**: WebGL rendering via Three.js & React Three Fiber with relative-to-center float32 precision, elevation/RGB/intensity coloring, preset camera views, live XYZ cursor readout, point size adjustment, grid/axes toggles, and server-side subsampling for large clouds.
4. **AI-Powered Object Detection**: Open3D RANSAC ground plane removal + DBSCAN 3D clustering + PyTorch `PointNetClusterClassifier` / morphometric classification for Buildings, Trees, Roads, Vehicles, People, Poles, Bridges, Rocks, and Terrain Obstacles—clearly distinguishing estimated geometric classifications from trained neural weights.
5. **Advanced Terrain Analysis**: Generates DEM, DSM, DTM (when ground points support it), Slope, Aspect, Hillshade, Elevation Contours, and Terrain Surface Classification grids with interactive 2D raster visualization.
6. **3D Environment Reconstruction**: Open3D Screened Poisson, Ball Pivoting, and Alpha Shape surface mesh reconstruction with ground extraction, building footprint counts, surface area, and downloadable `.ply` meshes.
7. **Interactive Measurement Tools**: Pick points directly on the 3D point cloud for Distance, Height (ΔZ), Planar Area, Volume, Coordinate Inspection, and Bounding Box measurements stored in SQLite.
8. **Downloadable Reports**: Export PDF, CSV, and JSON metadata engineering reports.
9. **Live LiDAR Scanning & Compatibility Checker**: Honest GREEN / YELLOW / RED hardware detector, WebSocket live streaming, REST sensor ingestion for Apple ARKit/RoomPlan, Android ARCore Depth API, and External Hardware SDKs, plus a clearly separated **CAMERA-BASED DEPTH ESTIMATION – NOT ACTUAL LiDAR** experimental viewer.

---

## Windows Installation & Execution (PowerShell)

### 1. Navigate to the Project Directory
```powershell
cd C:\Users\Lenovo\Desktop\abcsds\lidar-ai-platform
```

### 2. Configure Environment Files (Optional)
```powershell
Copy-Item .env.example backend\.env
Copy-Item .env.example frontend\.env.local
```

### 3. Install Python Backend Dependencies
*(If you prefer a virtual environment, create one with `python -m venv backend\.venv` and activate it with `.\backend\.venv\Scripts\Activate.ps1` before running pip.)*
```powershell
cd backend
pip install -r requirements.txt
```

### 4. Install Frontend Dependencies
```powershell
cd ..\frontend
npm install
```

### 5. One-Click Permanent Startup & Auto-Start on Windows

To run the platform permanently as detached background services (survives closing terminals and chat sessions) and automatically start on Windows logon:

```powershell
cd C:\Users\Lenovo\Desktop\abcsds\lidar-ai-platform
.\install-autostart.ps1
```

Or manage manually:
- Double-click **`Start-TerraScan.bat`** (or run `.\start-platform.ps1 -OpenBrowser`) to start both servers and open `http://localhost:3000`.
- Run `.\stop-platform.ps1` to stop both services.
- Run `.\uninstall-autostart.ps1` to remove the Windows logon task.

### 6. Manual Startup (Alternative) — Backend Server (Terminal 1)
```powershell
cd C:\Users\Lenovo\Desktop\abcsds\lidar-ai-platform\backend
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
- Interactive Swagger API Docs: `http://127.0.0.1:8000/docs`

### 7. Manual Startup — Frontend Application (Terminal 2)
For development mode:
```powershell
cd C:\Users\Lenovo\Desktop\abcsds\lidar-ai-platform\frontend
npm run dev
```
Or for production build & run:
```powershell
cd C:\Users\Lenovo\Desktop\abcsds\lidar-ai-platform\frontend
npm run build
npm run start
```
- Open Dashboard in Browser: `http://localhost:3000`

---

## Running Automated Checks

```powershell
# Backend tests
cd C:\Users\Lenovo\Desktop\abcsds\lidar-ai-platform\backend
python -m pytest -v

# Frontend TypeScript & production build checks
cd C:\Users\Lenovo\Desktop\abcsds\lidar-ai-platform\frontend
npm run typecheck
npm run build
```
