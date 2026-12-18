import {
  DetectedObject,
  NaturalLanguageQueryResult,
  SceneInsight,
} from '@/types/lidar';

const SYNONYMS: Record<string, string[]> = {
  Vehicle: ['vehicle', 'vehicles', 'car', 'cars', 'truck', 'trucks', 'bus', 'motorcycle', 'bicycle', 'train'],
  Building: ['building', 'buildings', 'house', 'houses', 'structure', 'structures', 'abandoned building'],
  Road: ['road', 'roads', 'street', 'highway', 'corridor', 'lane', 'damaged road'],
  Bridge: ['bridge', 'bridges', 'overpass'],
  Pole: ['pole', 'poles', 'electric pole', 'light pole', 'tower', 'pylon'],
  Tree: ['tree', 'trees', 'forest', 'canopy', 'vegetation', 'plant', 'fallen tree'],
  Rock: ['rock', 'rocks', 'boulder', 'boulders', 'stone', 'landslide'],
  Person: ['person', 'people', 'pedestrian', 'human'],
  Animal: ['animal', 'animals', 'dog', 'cat', 'cattle', 'horse', 'bird'],
  'Terrain Obstacle': ['obstacle', 'obstacles', 'debris', 'barrier', 'damaged', 'construction'],
  'Unknown Object – Requires Classification': ['unknown', 'unusual', 'anomaly', 'unclassified'],
};

const COLORS = ['red', 'green', 'blue', 'yellow', 'white', 'black', 'gray', 'grey', 'brown', 'orange'];

function boxDist2d(a: DetectedObject, b: DetectedObject): number {
  const dx = Math.max(0, b.min_bounds[0] - a.max_bounds[0], a.min_bounds[0] - b.max_bounds[0]);
  const dy = Math.max(0, b.min_bounds[1] - a.max_bounds[1], a.min_bounds[1] - b.max_bounds[1]);
  return Math.hypot(dx, dy);
}

function matchRgb(rgb: [number, number, number] | null | undefined, color: string): boolean {
  if (!rgb) return false;
  const [r, g, b] = rgb;
  if (color === 'red') return r > 0.45 && r > g * 1.35 && r > b * 1.35;
  if (color === 'green') return g > 0.35 && g > r * 1.15 && g > b * 1.15;
  if (color === 'blue') return b > 0.4 && b > r * 1.3 && b > g * 1.1;
  if (color === 'yellow') return r > 0.55 && g > 0.5 && b < 0.4;
  if (color === 'gray' || color === 'grey') return Math.abs(r - g) < 0.12 && Math.abs(g - b) < 0.12;
  if (color === 'white') return r > 0.75 && g > 0.75 && b > 0.75;
  if (color === 'black') return r < 0.22 && g < 0.22 && b < 0.22;
  if (color === 'brown') return r > g && g > b && r > 0.35;
  if (color === 'orange') return r > 0.6 && g > 0.25 && g < 0.65 && b < 0.3;
  return false;
}

export function queryObjectsClient(
  objects: DetectedObject[],
  query: string,
  hasColors: boolean
): NaturalLanguageQueryResult {
  const q = query.trim().toLowerCase();
  const categories = Object.entries(SYNONYMS)
    .filter(([, syns]) => syns.some((s) => q.includes(s)))
    .map(([cat]) => cat);

  const colors = COLORS.filter((c) => new RegExp(`\\b${c}\\b`).test(q));
  let minSize: number | null = null;
  const m = q.match(/(?:larger|bigger|taller|greater|above|>)\s*(?:than\s*)?(\d+(?:\.\d+)?)\s*(?:m|meter|meters)?/);
  if (m) minSize = Number(m[1]);
  else if (q.includes('one meter') || q.includes('1 meter')) minSize = 1.0;

  const relations: string[] = [];
  if (q.includes('near building') || q.includes('near house')) relations.push('near_building');
  if (q.includes('on the road') || q.includes('blocking a road') || q.includes('on road') || q.includes('near road')) {
    relations.push('near_or_on_road');
  }
  if (q.includes('above ground')) relations.push('above_ground');
  if (q.includes('fallen')) relations.push('fallen_elongated');

  const buildings = objects.filter((o) => o.category === 'Building');
  const roads = objects.filter((o) => o.category === 'Road');
  const warnings: string[] = [];

  if (colors.length > 0 && !hasColors) {
    warnings.push(
      `Requested color (${colors.join(', ')}), but this LiDAR cloud has no RGB channels.`
    );
  }

  const matched = objects.filter((obj) => {
    if (categories.length > 0) {
      const ok =
        categories.includes(obj.category) ||
        (categories.includes('Unknown Object – Requires Classification') &&
          obj.status_tier === 'unknown');
      if (!ok) return false;
    }
    if (minSize !== null && Math.max(...obj.dimensions) < minSize) return false;
    if (colors.length > 0 && (!hasColors || !colors.some((c) => matchRgb(obj.mean_rgb, c)))) {
      return false;
    }
    if (relations.includes('near_building')) {
      if (buildings.length === 0 || Math.min(...buildings.map((b) => boxDist2d(obj, b))) > 12) {
        return false;
      }
    }
    if (relations.includes('near_or_on_road')) {
      if (obj.category === 'Road') return false;
      if (roads.length === 0 || Math.min(...roads.map((r) => boxDist2d(obj, r))) > 2.5) {
        return false;
      }
    }
    if (relations.includes('above_ground') && obj.category === 'Road') return false;
    if (relations.includes('fallen_elongated')) {
      const [dx, dy, dz] = obj.dimensions;
      if (!(Math.max(dx, dy) > 2.5 && dz < 1.8)) return false;
    }
    return true;
  });

  if (matched.length === 0) {
    warnings.push(`No 3D clusters matched "${query}".`);
  }

  return {
    parsed_query: { raw_query: query, categories, colors, min_size_m: minSize, relations },
    matched_count: matched.length,
    matched_ids: matched.map((o) => o.id),
    warnings,
  };
}

export function buildSceneInsightsClient(objects: DetectedObject[]): {
  total_insights: number;
  insights: SceneInsight[];
} {
  const buildings = objects.filter((o) => o.category === 'Building');
  const roads = objects.filter((o) => o.category === 'Road');
  const trees = objects.filter((o) => o.category === 'Tree');
  const unknowns = objects.filter((o) => o.status_tier === 'unknown' || o.category.includes('Unknown'));
  const insights: SceneInsight[] = [];

  if (roads.length && buildings.length) {
    const near = buildings.filter((b) => Math.min(...roads.map((r) => boxDist2d(b, r))) <= 25);
    if (near.length) {
      insights.push({
        type: 'infrastructure_proximity',
        title: 'Buildings Adjacent to Road Corridor',
        description: `${near.length} building(s) detected within 25 m of road surface.`,
        related_ids: [...near.map((b) => b.id), ...roads.map((r) => r.id)],
      });
    }
  }
  if (roads.length && trees.length) {
    const near = trees.filter((t) => Math.min(...roads.map((r) => boxDist2d(t, r))) <= 15);
    if (near.length) {
      insights.push({
        type: 'vegetation_corridor',
        title: 'Road Surrounded by Trees / Vegetation',
        description: `${near.length} tree(s) bordering road corridor within 15 m.`,
        related_ids: near.map((t) => t.id),
      });
    }
  }
  if (roads.length) {
    const obs = objects.filter(
      (o) =>
        !['Road', 'Building', 'Pole'].includes(o.category) &&
        Math.min(...roads.map((r) => boxDist2d(o, r))) <= 1.5
    );
    if (obs.length) {
      insights.push({
        type: 'road_obstruction',
        title: 'Potential Objects / Vehicles on Road',
        description: `${obs.length} object(s) located directly on or within 1.5 m of the road.`,
        related_ids: obs.map((o) => o.id),
      });
    }
  }
  if (trees.length) {
    insights.push({
      type: 'vegetation_distribution',
      title: 'Vegetation & Canopy Distribution',
      description: `Identified ${trees.length} tree cluster(s) across the scanned environment.`,
      related_ids: trees.map((t) => t.id),
    });
  }
  if (unknowns.length) {
    insights.push({
      type: 'anomaly_discovery',
      title: 'Unclassified / Unknown 3D Clusters',
      description: `${unknowns.length} cluster(s) require manual human classification.`,
      related_ids: unknowns.map((u) => u.id),
    });
  }
  return { total_insights: insights.length, insights };
}
