from __future__ import annotations

import math
import re
from typing import Any, Dict, List, Optional, Tuple


CATEGORY_SYNONYMS: Dict[str, List[str]] = {
    # Transportation
    "Vehicle": ["vehicle", "vehicles", "car", "cars", "truck", "trucks", "bus", "buses", "van", "motorcycle", "bicycle", "train", "traffic"],
    "Construction Vehicle": ["excavator", "crane", "bulldozer", "construction equipment", "construction vehicle", "loader"],
    # Infrastructure
    "Building": ["building", "buildings", "house", "houses", "structure", "structures", "abandoned building", "warehouse", "roof"],
    "Road": ["road", "roads", "street", "highway", "corridor", "lane", "pavement", "damaged road"],
    "Bridge": ["bridge", "bridges", "overpass", "viaduct"],
    "Pole": ["pole", "poles", "electric pole", "light pole", "tower", "towers", "pylon", "power line"],
    # Nature
    "Tree": ["tree", "trees", "forest", "forests", "canopy", "vegetation", "plant", "plants", "fallen tree", "fallen trees"],
    "Rock": ["rock", "rocks", "boulder", "boulders", "stone", "outcrop", "landslide"],
    # People / Animals
    "Person": ["person", "people", "pedestrian", "pedestrians", "human", "worker"],
    "Animal": ["animal", "animals", "dog", "dogs", "cat", "cattle", "cow", "horse", "horses", "bird", "wildlife"],
    # Environmental / General
    "Terrain Obstacle": ["obstacle", "obstacles", "debris", "barrier", "barriers", "container", "equipment", "damaged", "irregularity"],
    "Unknown Object – Requires Classification": ["unknown", "unusual", "anomaly", "anomalies", "unclassified"],
}

COLOR_KEYWORDS = ["red", "green", "blue", "yellow", "white", "black", "gray", "grey", "brown", "orange"]


def parse_natural_language_query(query: str) -> Dict[str, Any]:
    q = query.strip().lower()
    matched_categories: List[str] = []
    for cat, syns in CATEGORY_SYNONYMS.items():
        if any(s in q for s in syns):
            matched_categories.append(cat)

    matched_colors = [c for c in COLOR_KEYWORDS if re.search(rf"\b{c}\b", q)]

    min_size_m: Optional[float] = None
    size_match = re.search(r"(?:larger|bigger|taller|greater|above|>)\s*(?:than\s*)?(\d+(?:\.\d+)?)\s*(?:m|meter|meters)?", q)
    if size_match:
        min_size_m = float(size_match.group(1))
    elif "one meter" in q or "1 meter" in q:
        min_size_m = 1.0

    relations: List[str] = []
    if "near building" in q or "near house" in q:
        relations.append("near_building")
    if "on the road" in q or "blocking a road" in q or "blocking road" in q or "on road" in q or "near road" in q:
        relations.append("near_or_on_road")
    if "above ground" in q:
        relations.append("above_ground")
    if "fallen" in q or "horizontal" in q:
        relations.append("fallen_elongated")
    if "slope" in q or "mountain" in q:
        relations.append("elevated_slope")

    return {
        "raw_query": query,
        "categories": matched_categories,
        "colors": matched_colors,
        "min_size_m": min_size_m,
        "relations": relations,
    }


def _box_distance_2d(a: Dict[str, Any], b: Dict[str, Any]) -> float:
    ax0, ay0 = a["min_bounds"][0], a["min_bounds"][1]
    ax1, ay1 = a["max_bounds"][0], a["max_bounds"][1]
    bx0, by0 = b["min_bounds"][0], b["min_bounds"][1]
    bx1, by1 = b["max_bounds"][0], b["max_bounds"][1]
    dx = max(0.0, bx0 - ax1, ax0 - bx1)
    dy = max(0.0, by0 - ay1, ay0 - by1)
    return math.hypot(dx, dy)


def _matches_color(mean_rgb: Optional[List[float]], color_name: str) -> bool:
    if not mean_rgb or len(mean_rgb) < 3:
        return False
    r, g, b = mean_rgb[0], mean_rgb[1], mean_rgb[2]
    if color_name == "red":
        return r > 0.45 and r > g * 1.35 and r > b * 1.35
    if color_name == "green":
        return g > 0.35 and g > r * 1.15 and g > b * 1.15
    if color_name == "blue":
        return b > 0.4 and b > r * 1.3 and b > g * 1.1
    if color_name == "yellow":
        return r > 0.55 and g > 0.5 and b < 0.4
    if color_name in {"gray", "grey"}:
        return abs(r - g) < 0.12 and abs(g - b) < 0.12 and 0.2 <= (r + g + b) / 3 <= 0.75
    if color_name == "white":
        return r > 0.75 and g > 0.75 and b > 0.75
    if color_name == "black":
        return r < 0.22 and g < 0.22 and b < 0.22
    if color_name == "brown":
        return r > g > b and r > 0.35
    if color_name == "orange":
        return r > 0.6 and 0.25 < g < 0.65 and b < 0.3
    return False


def filter_objects_by_query(
    objects: List[Dict[str, Any]],
    query: str,
    has_colors: bool,
) -> Dict[str, Any]:
    parsed = parse_natural_language_query(query)
    cats = parsed["categories"]
    colors = parsed["colors"]
    min_size = parsed["min_size_m"]
    relations = parsed["relations"]

    buildings = [o for o in objects if o["category"] == "Building"]
    roads = [o for o in objects if o["category"] == "Road"]

    matched: List[Dict[str, Any]] = []
    warnings: List[str] = []

    if colors and not has_colors:
        warnings.append(
            f"Requested color filter ({', '.join(colors)}), but this LiDAR point cloud has no RGB color channels. Color matching cannot be verified."
        )

    for obj in objects:
        if cats:
            cat_match = obj["category"] in cats
            # Map construction vehicle / damaged / fallen requests to plausible candidates
            if "Construction Vehicle" in cats and obj["category"] == "Vehicle":
                cat_match = True
            if "Unknown Object – Requires Classification" in cats and obj.get("status_tier") == "unknown":
                cat_match = True
            if not cat_match:
                continue

        if min_size is not None:
            if max(obj["dimensions"]) < min_size:
                continue

        if colors:
            if not has_colors or not any(_matches_color(obj.get("mean_rgb"), c) for c in colors):
                continue

        if "near_building" in relations:
            if not buildings or min(_box_distance_2d(obj, b) for b in buildings) > 12.0:
                continue

        if "near_or_on_road" in relations:
            if obj["category"] == "Road":
                continue
            if not roads or min(_box_distance_2d(obj, r) for r in roads) > 2.5:
                continue

        if "above_ground" in relations:
            if obj["category"] == "Road":
                continue

        if "fallen_elongated" in relations:
            dx, dy, dz = obj["dimensions"]
            if not (max(dx, dy) > 2.5 and dz < 1.8):
                continue

        matched.append(obj)

    if not matched:
        warnings.append(
            f"No 3D clusters confidently matched '{query}'. Try lowering the confidence threshold, inspecting Unknown Objects, or connecting an RGB/Open-Vocab vision sensor."
        )

    return {
        "parsed_query": parsed,
        "matched_count": len(matched),
        "matched_ids": [o["id"] for o in matched],
        "warnings": warnings,
    }


def analyze_scene_relationships(objects: List[Dict[str, Any]]) -> Dict[str, Any]:
    buildings = [o for o in objects if o["category"] == "Building"]
    roads = [o for o in objects if o["category"] == "Road"]
    trees = [o for o in objects if o["category"] == "Tree"]
    vehicles = [o for o in objects if o["category"] == "Vehicle"]
    unknowns = [o for o in objects if o.get("status_tier") == "unknown" or "Unknown" in o["category"]]

    insights: List[Dict[str, Any]] = []

    if roads and buildings:
        near_bldgs = [b for b in buildings if min(_box_distance_2d(b, r) for r in roads) <= 25.0]
        if near_bldgs:
            insights.append({
                "type": "infrastructure_proximity",
                "title": "Buildings Adjacent to Road Corridor",
                "description": f"{len(near_bldgs)} building structure(s) detected within 25 m of road surface.",
                "related_ids": [b["id"] for b in near_bldgs] + [r["id"] for r in roads],
            })

    if roads and trees:
        roadside_trees = [t for t in trees if min(_box_distance_2d(t, r) for r in roads) <= 15.0]
        if roadside_trees:
            insights.append({
                "type": "vegetation_corridor",
                "title": "Road Surrounded by Trees / Vegetation",
                "description": f"{len(roadside_trees)} tree(s) bordering road corridor within 15 m.",
                "related_ids": [t["id"] for t in roadside_trees],
            })

    if roads:
        obstacles = [
            o for o in objects
            if o["category"] not in {"Road", "Building", "Pole"}
            and min(_box_distance_2d(o, r) for r in roads) <= 1.5
        ]
        if obstacles:
            insights.append({
                "type": "road_obstruction",
                "title": "Potential Objects / Vehicles on Road",
                "description": f"{len(obstacles)} object(s) (e.g., {', '.join(sorted({o['category'] for o in obstacles}))}) located directly on or within 1.5 m of the road.",
                "related_ids": [o["id"] for o in obstacles],
            })

    if trees:
        insights.append({
            "type": "vegetation_distribution",
            "title": "Vegetation & Canopy Distribution",
            "description": f"Identified {len(trees)} tree cluster(s) across the scanned environment.",
            "related_ids": [t["id"] for t in trees],
        })

    if unknowns:
        insights.append({
            "type": "anomaly_discovery",
            "title": "Unclassified / Unknown 3D Clusters",
            "description": f"{len(unknowns)} cluster(s) require manual human classification.",
            "related_ids": [u["id"] for u in unknowns],
        })

    return {
        "total_insights": len(insights),
        "insights": insights,
    }
