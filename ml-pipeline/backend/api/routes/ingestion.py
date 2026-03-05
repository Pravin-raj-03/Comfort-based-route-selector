from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import List, Dict, Any, Optional
import numpy as np
import sys
import os
from pathlib import Path
import json

# DB file path
DB_FILE = Path(__file__).parent.parent.parent.parent / "data" / "comfort_db.json"
REPORT_DB = Path(__file__).parent.parent.parent.parent / "data" / "reports_db.json"
os.makedirs(DB_FILE.parent, exist_ok=True)

# Add project root to path for imports
sys.path.append(str(Path(__file__).parent.parent.parent.parent))

from inference.pipeline import RoadComfortPipeline
from api.utils.geo_utils import get_nearest_osm_way, get_road_fragment

router = APIRouter()

# Global pipeline and DB (in-memory for prototype)
pipeline = None
# db structure: { "way_id": { "total_score": float, "count": int, "trips": List[str], "metadata": dict } }
comfort_db = {}
reports_db = []

def load_db():
    global comfort_db, reports_db
    if DB_FILE.exists():
        try:
            with open(DB_FILE, "r") as f:
                comfort_db = json.load(f)
            print(f"✅ Loaded {len(comfort_db)} road segments.")
        except: comfort_db = {}
    
    if REPORT_DB.exists():
        try:
            with open(REPORT_DB, "r") as f:
                reports_db = json.load(f)
            print(f"✅ Loaded {len(reports_db)} manual reports.")
        except: reports_db = []

def save_db():
    try:
        with open(DB_FILE, "w") as f:
            json.dump(comfort_db, f, indent=2)
        with open(REPORT_DB, "w") as f:
            json.dump(reports_db, f, indent=2)
    except Exception as e:
        print(f"❌ Error saving records: {e}")

# Initial load
load_db()

def get_pipeline():
    global pipeline
    if pipeline is None:
        model_dir = Path(__file__).parent.parent.parent.parent / "inference" / "models"
        pipeline = RoadComfortPipeline(
            lstm_encoder_path=str(model_dir / "lstm_encoder_best.pt"),
            rf_classifier_path=str(model_dir / "rf_classifier.pkl"),
            scaler_path=str(model_dir / "scaler.pkl"),
            device="cpu"
        )
    return pipeline

class SensorWindow(BaseModel):
    data: List[List[float]]  # [T, 6]
    timestamp: float
    latitude: float
    longitude: float
    speed: float = 0.0
    heading: float = 0.0

class IngestionRequest(BaseModel):
    trip_id: str
    windows: List[SensorWindow]

@router.post("/ingest")
async def ingest_sensor_data(request: IngestionRequest):
    """
    Receives sensor windows, matches to OSM roads, and updates aggregated comfort scores.
    """
    p = get_pipeline()
    results = []
    
    for window in request.windows:
        sensor_array = np.array(window.data)
        
        # Calculate comfort score
        prediction = p.predict(
            sensor_array, 
            speed=window.speed, 
            heading=window.heading
        )
        
        score = prediction["comfort_score"]
        
        # Match to OSM segment
        osm_data = get_nearest_osm_way(window.latitude, window.longitude)
        way_id = str(osm_data["way_id"]) if osm_data else "Unknown"
        
        # Update Database
        if way_id != "Unknown":
            # Fragmentation: Get the 200m bucket ID
            fragment_id = get_road_fragment(window.latitude, window.longitude, way_id)
            
            if fragment_id not in comfort_db:
                comfort_db[fragment_id] = {
                    "total_score": 0.0, 
                    "count": 0, 
                    "trips": [],
                    "metadata": osm_data,
                    "way_id": way_id # Store original way_id for aggregation
                }
            
            comfort_db[fragment_id]["total_score"] += score
            comfort_db[fragment_id]["count"] += 1
            if request.trip_id not in comfort_db[fragment_id]["trips"]:
                comfort_db[fragment_id]["trips"].append(request.trip_id)
        
        formatted_result = {
            "timestamp": window.timestamp,
            "latitude": window.latitude,
            "longitude": window.longitude,
            "way_id": way_id,
            "road_name": osm_data["street_name"] if osm_data else "Unknown",
            "comfort_score": score,
            "pothole_detected": prediction["pothole"],
            "mode": "Walking" if window.speed < 1.4 else "Vehicle" # 1.4 m/s is avg walking speed
        }
        
        results.append(formatted_result)
    
    # Persist changes
    save_db()
        
    return {
        "trip_id": request.trip_id,
        "processed_count": len(results),
        "results": results,
        "db_status": f"Stored scores for {len(comfort_db)} road segments"
    }

    return output

class ManualReport(BaseModel):
    latitude: float
    longitude: float
    end_lat: Optional[float] = None  # For segment reporting
    end_lon: Optional[float] = None
    issue_type: str  # e.g., "Pothole", "Construction", "Narrow Road"
    description: Optional[str] = ""
    timestamp: float
    image_data: Optional[str] = None  # Base64 encoded image

@router.post("/report")
async def report_road_issue(report: ManualReport):
    """Stores manual user reports about road conditions."""
    global reports_db
    
    # Match to OSM segment for better searching later
    osm_data = get_nearest_osm_way(report.latitude, report.longitude)
    
    entry = {
        **report.dict(),
        "way_id": str(osm_data["way_id"]) if osm_data else "Unknown",
        "road_name": osm_data["street_name"] if osm_data else "Unknown"
    }
    
    reports_db.append(entry)
    save_db()
    
    logger.info(f"New report added: {report.issue_type} at {entry['road_name']}")
    return {"status": "success", "report_id": len(reports_db)}

@router.get("/reports")
async def get_all_reports():
    """Returns all manual reports."""
    return reports_db

def get_db_health():
    """Returns connectivity and stats for health checks."""
    return {
        "comfort_segments": len(comfort_db),
        "manual_reports": len(reports_db),
        "pipeline_active": pipeline is not None,
        "storage": "local_json"
    }

def get_comfort_by_road_name() -> Dict[str, Dict[str, Any]]:
    """
    Returns a mapping of road names to their average comfort data.
    Aggregates all fragments belonging to the same road name.
    """
    index = {}
    for fragment_id, data in comfort_db.items():
        name = data["metadata"].get("street_name")
        if name and name != "Unknown":
            if name not in index:
                index[name] = {
                    "total_score": 0.0,
                    "count": 0,
                    "trip_count": 0
                }
            index[name]["total_score"] += data["total_score"]
            index[name]["count"] += data["count"]
            # Approximate trip count across fragments
            index[name]["trip_count"] += len(data.get("trips", []))
    
    # Calculate averages
    processed = {}
    for name, stats in index.items():
        processed[name] = {
            "avg_score": stats["total_score"] / stats["count"],
            "trip_count": stats["trip_count"]
        }
    return processed

class RouteClassificationRequest(BaseModel):
    way_ids: List[str]

@router.post("/classify")
async def classify_route(request: RouteClassificationRequest):
    """
    Classifies a list of OSM Way IDs into comfort levels.
    """
    route_details = []
    overall_score = 0.0
    segments_found = 0
    
    for way_id in request.way_ids:
        if way_id in comfort_db:
            avg_score = comfort_db[way_id]["total_score"] / comfort_db[way_id]["count"]
            segments_found += 1
            overall_score += avg_score
            
            # Categorize
            if avg_score >= 0.8:
                level = "Smooth"
                color = "Green"
            elif avg_score >= 0.5:
                level = "Moderate"
                color = "Yellow"
            else:
                level = "Poor"
                color = "Red"
                
            route_details.append({
                "way_id": way_id,
                "comfort_level": level,
                "color": color,
                "score": round(avg_score, 4),
                "name": comfort_db[way_id]["metadata"].get("street_name", "Unknown")
            })
        else:
            route_details.append({
                "way_id": way_id,
                "comfort_level": "Unknown",
                "color": "Grey",
                "score": None,
                "name": "No Data"
            })
            
    final_score = overall_score / segments_found if segments_found > 0 else 0.5
    
    return {
        "overall_comfort_score": round(final_score, 4),
        "classification": "Preferred" if final_score > 0.75 else "Not Recommended",
        "segments": route_details
    }
@router.get("/fragments/nearby")
async def get_nearby_fragments(lat: float, lon: float, radius_m: float = 500.0):
    """
    Returns comfort fragments near a given location.
    Used for selectable fragments in the reporting UI.
    """
    nearby = []
    
    # Simple distance check for the prototype
    # In production, use a spatial index (R-Tree)
    for frag_id, data in comfort_db.items():
        # Fallback to parsing frag_id
        try:
            if ":" in frag_id:
                coords_part = frag_id.split(":")[1]
                f_lat_bucket, f_lon_bucket = map(float, coords_part.split("_"))
                res = 0.002
                f_lat = f_lat_bucket * res
                f_lon = f_lon_bucket * res
            else:
                continue
        except:
            continue

        # Very rough Euclidean distance (sufficient for 500m radius in small areas)
        # 1 degree approx 111km
        dist_km = np.sqrt(((lat - f_lat)**2) + ((lon - f_lon)**2)) * 111.0
        
        if dist_km * 1000.0 <= radius_m:
            avg_score = data["total_score"] / data["count"] if data["count"] > 0 else 0.85
            nearby.append({
                "id": frag_id,
                "lat": f_lat,
                "lon": f_lon,
                "comfort_score": round(avg_score, 4),
                "street_name": data["metadata"].get("street_name", "Unknown"),
                "way_id": data.get("way_id")
            })
            
    return {"fragments": nearby[:20]} # Limit to 20 for UI performance
@router.get("/analytics/stats")
async def get_analytics_stats():
    """Returns global statistics for the admin dashboard."""
    issue_counts = {}
    for r in reports_db:
        itype = r.get("issue_type", "Unknown")
        issue_counts[itype] = issue_counts.get(itype, 0) + 1
        
    scores = [v["total_score"]/v["count"] for v in comfort_db.values() if v["count"] > 0]
    avg_comfort = np.mean(scores) if scores else 0.85
    
    return {
        "total_segments": len(comfort_db),
        "total_reports": len(reports_db),
        "average_comfort": round(float(avg_comfort), 3),
        "issue_distribution": issue_counts,
        "recent_reports": reports_db[-10:][::-1]
    }

@router.get("/analytics/heatmap")
async def get_heatmap_data():
    """Returns coordinate data for heatmap visualization."""
    heatmap_points = []
    # Include reports as high intensity points
    for r in reports_db:
        heatmap_points.append({
            "lat": r["latitude"],
            "lon": r["longitude"],
            "weight": 1.0,
            "type": "report"
        })
    
    # Include fragments with low comfort scores
    for frag_id, data in comfort_db.items():
        avg_score = data["total_score"] / data["count"] if data["count"] > 0 else 1.0
        if avg_score < 0.7:
            try:
                coords_part = frag_id.split(":")[1]
                f_lat_bucket, f_lon_bucket = map(float, coords_part.split("_"))
                res = 0.002
                heatmap_points.append({
                    "lat": f_lat_bucket * res,
                    "lon": f_lon_bucket * res,
                    "weight": 0.5 + (0.5 * (1.0 - avg_score)),
                    "type": "fragment"
                })
            except: continue
            
    return {"points": heatmap_points}
