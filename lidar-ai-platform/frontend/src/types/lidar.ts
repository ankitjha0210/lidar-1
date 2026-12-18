export type NavSection =
  | 'overview'
  | 'live-scan'
  | 'viewer'
  | 'datasets'
  | 'detection'
  | 'terrain'
  | 'reconstruction'
  | 'measurements'
  | 'reports'
  | 'settings';

export type CompatibilityLevel = 'GREEN' | 'YELLOW' | 'RED';

export interface DeviceCompatibilityReport {
  level: CompatibilityLevel;
  summary: string;
  deviceInfo: {
    platform: string;
    userAgent: string;
    hardwareConcurrency: number;
    maxTouchPoints: number;
    isMobile: boolean;
    isIOS: boolean;
    isAndroid: boolean;
  };
  browserInfo: {
    name: string;
    webGL2Supported: boolean;
    webXRSupported: boolean;
    mediaDevicesSupported: boolean;
    webSocketSupported: boolean;
  };
  cameraPermission: 'granted' | 'denied' | 'prompt' | 'unsupported' | 'unknown';
  lidarHardwareAvailable: boolean;
  supportedMethods: string[];
  connectionStatus: 'connected' | 'ready-bridge' | 'unavailable';
}

export interface BoundingBox3D {
  min_x: number;
  min_y: number;
  min_z: number;
  max_x: number;
  max_y: number;
  max_z: number;
  size_x: number;
  size_y: number;
  size_z: number;
  center: [number, number, number];
}

export interface Dataset {
  id: string;
  name: string;
  original_filename: string;
  file_format: string;
  file_size_bytes: number;
  point_count: number;
  has_colors: boolean;
  has_normals: boolean;
  has_intensity: boolean;
  has_classification: boolean;
  bounding_box: BoundingBox3D | null;
  source_type: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface PointCloudPreviewData {
  dataset_id: string;
  total_points: number;
  sampled_points: number;
  positions: number[]; // flat [x,y,z,...]
  colors: number[] | null; // flat [r,g,b,...] normalized 0..1
  intensities: number[] | null;
  bounding_box: BoundingBox3D;
}

export type ObjectCategory =
  | 'Building'
  | 'Tree'
  | 'Road'
  | 'Vehicle'
  | 'Person'
  | 'Pole'
  | 'Bridge'
  | 'Rock'
  | 'Terrain Obstacle'
  | 'Ground';

export type ObjectStatusTier = 'confirmed' | 'probable' | 'uncertain' | 'unknown';

export interface SceneInsight {
  type: string;
  title: string;
  description: string;
  related_ids: string[];
}

export interface DetectedObject {
  id: string;
  dataset_id: string;
  category: ObjectCategory | string;
  classification_method: 'neural_pointnet' | 'geometric_heuristic' | 'hybrid' | 'manual_user_classification';
  is_estimated: boolean;
  status_tier?: ObjectStatusTier;
  mean_rgb?: [number, number, number] | null;
  confidence: number;
  center: [number, number, number];
  dimensions: [number, number, number]; // width, depth, height
  min_bounds: [number, number, number];
  max_bounds: [number, number, number];
  point_count: number;
  label_note: string;
}

export interface ObjectDetectionResult {
  dataset_id: string;
  job_id: string;
  total_objects: number;
  category_counts: Record<string, number>;
  scene_understanding?: {
    total_insights: number;
    insights: SceneInsight[];
  };
  model_info: {
    neural_model: string;
    geometric_pipeline: string;
    weights_loaded: boolean;
    note: string;
  };
  objects: DetectedObject[];
  created_at: string;
}

export interface NaturalLanguageQueryResult {
  parsed_query: {
    raw_query: string;
    categories: string[];
    colors: string[];
    min_size_m: number | null;
    relations: string[];
  };
  matched_count: number;
  matched_ids: string[];
  warnings: string[];
}

export interface ModelRegistryStatus {
  hardware: {
    torch_available: boolean;
    cuda_available: boolean;
    device: string;
    gpu_name: string | null;
    vram_gb: number;
    low_vram_6gb_optimization: boolean;
    recommended_dtype: string;
    free_disk_gb: number;
  };
  models: Array<{
    id: string;
    name: string;
    modality: string;
    status: string;
    loaded: boolean;
    vram_required_gb: number;
    disk_required_gb: number;
    device: string;
    notes: string;
    install_hint: string;
  }>;
  policy: string;
}

export interface TerrainGridData {
  rows: number;
  cols: number;
  resolution_m: number;
  min_x: number;
  max_x: number;
  min_y: number;
  max_y: number;
  dem: number[][];
  dsm: number[][];
  dtm: number[][] | null;
  slope_deg: number[][];
  aspect_deg: number[][];
  hillshade: number[][];
  classification_grid: number[][];
  contours: Array<{
    elevation: number;
    segments: Array<[[number, number], [number, number]]>;
  }>;
}

export interface TerrainAnalysisResult {
  dataset_id: string;
  job_id: string;
  dtm_supported: boolean;
  ground_point_ratio: number;
  elevation_stats: {
    min_elevation_m: number;
    max_elevation_m: number;
    mean_elevation_m: number;
    std_elevation_m: number;
    relief_m: number;
    mean_slope_deg: number;
    max_slope_deg: number;
    flat_area_pct: number;
    moderate_slope_pct: number;
    steep_area_pct: number;
  };
  terrain_classes: Record<string, number>;
  grid: TerrainGridData;
  created_at: string;
}

export interface ReconstructionResult {
  dataset_id: string;
  job_id: string;
  method: string;
  vertex_count: number;
  triangle_count: number;
  surface_area_m2: number;
  volume_estimate_m3: number | null;
  is_watertight: boolean;
  ground_point_count: number;
  building_footprint_count: number;
  mesh_url: string;
  preview_vertices: number[];
  preview_indices: number[];
  preview_normals: number[];
  created_at: string;
}

export interface MeasurementRecord {
  id: string;
  dataset_id: string;
  measurement_type: 'distance' | 'height' | 'area' | 'volume' | 'coordinate' | 'bbox';
  label: string;
  value: number;
  unit: string;
  is_estimated: boolean;
  points: Array<[number, number, number]>;
  notes: string;
  created_at: string;
}

export interface ScanSession {
  id: string;
  session_name: string;
  sensor_type: string;
  integration_pathway: string;
  status: 'idle' | 'scanning' | 'paused' | 'stopped' | 'error';
  point_count: number;
  duration_seconds: number;
  dataset_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message: string;
}

export interface ViewerSettings {
  pointSize: number;
  colorMode: 'elevation' | 'rgb' | 'intensity' | 'classification';
  backgroundColor: string;
  showGrid: boolean;
  showAxes: boolean;
  showBoundingBoxes: boolean;
  maxRenderPoints: number;
}
