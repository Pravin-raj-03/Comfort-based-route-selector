import requests
import logging
from typing import Optional, Dict

logger = logging.getLogger(__name__)

OVERPASS_URL = "https://overpass-api.de/api/interpreter"

def get_nearest_osm_way(lat: float, lon: float, radius: float = 20.0) -> Optional[Dict]:
    """
    Finds the nearest OSM way (road) for a given GPS coordinate.
    
    Args:
        lat: Latitude
        lon: Longitude
        radius: Search radius in meters
        
    Returns:
        Dict with 'way_id', 'street_name', and 'road_type' if found.
    """
    # Overpass QL to find nearest way within radius
    query = f"""
    [out:json];
    way(around:{radius}, {lat}, {lon})["highway"];
    out tags;
    """
    
    try:
        response = requests.post(OVERPASS_URL, data={"data": query}, timeout=5)
        response.raise_for_status()
        data = response.json()
        
        if not data.get("elements"):
            # Try increasing radius slightly if nothing found
            if radius < 50:
                return get_nearest_osm_way(lat, lon, radius + 20)
            return None
        
        # Take the first element (nearest)
        element = data["elements"][0]
        tags = element.get("tags", {})
        
        return {
            "way_id": element["id"],
            "street_name": tags.get("name", "Unknown Road"),
            "road_type": tags.get("highway", "residential"),
            "speed_limit": tags.get("maxspeed", "N/A")
        }
        
    except Exception as e:
        logger.error(f"Error querying Overpass API: {e}")
        return None

def get_road_fragment(lat: float, lon: float, way_id: str, resolution: float = 0.002) -> str:
    """
    Returns a fragment identifier for a point on a road.
    Uses coordinate bucketing as a proxy for distance along the way.
    0.002 degrees is approx 200m at the equator.
    """
    # Simple spatial hashing per road
    lat_bucket = int(lat / resolution)
    lon_bucket = int(lon / resolution)
    return f"{way_id}:{lat_bucket}_{lon_bucket}"
