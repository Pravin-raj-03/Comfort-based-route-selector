from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import List, Dict, Any
import logging
from api.utils.routing_utils import get_route_candidates
from api.routes.ingestion import comfort_db

router = APIRouter()
logger = logging.getLogger(__name__)

class RouteRequest(BaseModel):
    start_lat: float
    start_lon: float
    end_lat: float
    end_lon: float
    vehicle_type: str = "car"  # car, bike, walking

@router.post("/route")
async def get_comfort_route(request: RouteRequest):
    """
    Calculates the best comfort route between two points.
    """
    candidates = get_route_candidates(
        request.start_lat, request.start_lon,
        request.end_lat, request.end_lon,
        request.vehicle_type
    )
    
    if not candidates:
        logger.error(f"OSRM returned no routes for {request}")
        raise HTTPException(status_code=404, detail="No routes found between these points.")
    
    from api.routes.ingestion import get_comfort_by_road_name, comfort_db
    from api.utils.geo_utils import get_road_fragment
    comfort_index = get_comfort_by_road_name()
    
    import time
    start_time = time.time()
    
    # Optimization: Build a spatial index for O(1) fragment lookup
    # index format: { "lat_bucket_lon_bucket": [fragment_ids] }
    spatial_index = {}
    for frag_id in comfort_db.keys():
        if ":" in frag_id:
            bucket_part = frag_id.split(":")[1]
            if bucket_part not in spatial_index:
                spatial_index[bucket_part] = []
            spatial_index[bucket_part].append(frag_id)
    
    scored_routes = []
    
    for i, route in enumerate(candidates):
        # Calculate Comfort Score for this route
        total_score = 0.0
        known_segments = 0
        total_trip_count = 0
        
        # 1. High Resolution: Sample points from geometry to check fragments
        route_points = []
        if route.get("geometry") and route["geometry"].get("coordinates"):
            coords = route["geometry"]["coordinates"]
            # Sample every ~5th point to avoid overkill but maintain resolution
            for j in range(0, len(coords), 5):
                p = coords[j]
                route_points.append({"lat": p[1], "lon": p[0]})
        
        # Track which fragment_ids we've already scored to avoid double counting
        scored_fragments = set()
        
        # Check for specific fragments using spatial index
        res = 0.002
        for p in route_points:
            lat_bucket = int(p["lat"] / res)
            lon_bucket = int(p["lon"] / res)
            bucket_key = f"{lat_bucket}_{lon_bucket}"
            
            if bucket_key in spatial_index:
                for frag_id in spatial_index[bucket_key]:
                    if frag_id not in scored_fragments:
                        data = comfort_db[frag_id]
                        avg_score = data["total_score"] / data["count"]
                        total_score += avg_score
                        known_segments += 1
                        total_trip_count += data["trip_count"] if "trip_count" in data else len(data.get("trips", []))
                        scored_fragments.add(frag_id)
        
        # 2. Fallback: Use road-name level data for parts of the route without fragment data
        if not scored_fragments:
            unique_names = set()
            for leg in route.get("legs", []):
                for step in leg.get("steps", []):
                    name = step.get("name")
                    if name and name != "":
                        unique_names.add(name)
            
            for name in unique_names:
                if name in comfort_index:
                    data = comfort_index[name]
                    total_score += data["avg_score"]
                    known_segments += 1
                    total_trip_count += data["trip_count"]
        
        # Final Comfort Index for Route
        # If no historical data for this route, assume a baseline of 0.85 (Smooth)
        if known_segments > 0:
            final_index = total_score / known_segments
        else:
            # Subtle variation for multiple routes if no data
            final_index = 0.85 - (i * 0.05) 
            
        route_summary = {
            "index": i,
            "duration": route.get("duration"),
            "distance": route.get("distance"),
            "geometry": route.get("geometry"),
            "legs": route.get("legs"), # Added for turn-by-turn steps
            "comfort_score": round(final_index, 4),
            "data_points": known_segments,
            "trips_validated": total_trip_count,
            "label": "Smoothest" if i == 0 else "Alternative"
        }
        
        scored_routes.append(route_summary)
    
    elapsed = time.time() - start_time
    logger.info(f"Route scoring completed in {elapsed:.4f}s for {len(candidates)} candidates")
    
    # Sort by comfort score descending
    scored_routes.sort(key=lambda x: x["comfort_score"], reverse=True)
    
    return {
        "best_comfort_route": scored_routes[0],
        "alternatives": scored_routes[1:]
    }
