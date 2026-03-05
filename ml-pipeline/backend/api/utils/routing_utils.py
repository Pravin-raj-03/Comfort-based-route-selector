import requests
import logging
from typing import List, Dict, Any, Optional

logger = logging.getLogger(__name__)

OSRM_BASE_URL = "http://router.project-osrm.org/route/v1/"

import time
def get_route_candidates(start_lat: float, start_lon: float, end_lat: float, end_lon: float, vehicle_type: str = "car") -> List[Dict[str, Any]]:
    """
    Fetches route candidates between two points using OSRM.
    Implements exponential backoff for resilience against 503 errors.
    """
    coords = f"{start_lon},{start_lat};{end_lon},{end_lat}"
    params = {
        "overview": "full",
        "geometries": "geojson",
        "alternatives": "true",
        "steps": "true"
    }
    
    profile = "driving"
    if vehicle_type == "bike":
        profile = "bicycle"
    elif vehicle_type == "walking":
        profile = "foot"
        
    url = f"{OSRM_BASE_URL}{profile}/{coords}"
    
    max_retries = 3
    base_delay = 1.0  # seconds
    
    for attempt in range(max_retries):
        try:
            response = requests.get(url, params=params, timeout=30)
            if response.status_code == 503:
                # OSRM is busy, retry
                wait_time = base_delay * (2 ** attempt)
                logger.warning(f"OSRM busy (503). Retrying in {wait_time}s... (Attempt {attempt+1}/{max_retries})")
                time.sleep(wait_time)
                continue
                
            response.raise_for_status()
            data = response.json()
            return data.get("routes", [])
            
        except Exception as e:
            if attempt == max_retries - 1:
                logger.error(f"OSRM API error after {max_retries} attempts: {e}")
                return []
            wait_time = base_delay * (2 ** attempt)
            time.sleep(wait_time)
    
    return []

def extract_way_ids_from_route(route: Dict[str, Any]) -> List[str]:
    """
    Extracts OSM Way IDs from a route's steps.
    Note: Public OSRM API doesn't always return Way IDs directly in steps.
    For a production system, we'd use a local Valhalla/GraphHopper instance.
    For this prototype, we will map-match the simplified geometry points.
    """
    # This is a simplification logic for the prototype
    way_ids = []
    for leg in route.get("legs", []):
        for step in leg.get("steps", []):
            # In some OSRM configurations, way_id or annotation data is available
            # Here we'll just return the name as a proxy or use coordinates for match
            way_ids.append(step.get("name", "Unknown Road"))
            
    return list(set(way_ids))
