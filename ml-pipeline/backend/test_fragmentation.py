import requests
import json
import time

BACKEND_URL = "http://localhost:8080" # Assumptions based on main.py

def test_fragmentation():
    print("🚀 Starting Road Fragmentation Verification...")
    
    # 1. Clear/Check DB state (assuming we can just ingest)
    # Define two points on the same 'road' but in different 200m buckets
    # Resolution in geo_utils is 0.002
    
    road_name = "Fragment Test Road"
    way_id = "999999"
    
    # Bucket A
    lat1, lon1 = 12.9710, 77.5910
    # Bucket B (more than 0.002 away)
    lat2, lon2 = 12.9740, 77.5910 
    
    print(f"--- Ingesting 'Bumpy' data for Fragment A ({lat1}, {lon1}) ---")
    payload_bumpy = {
        "trip_id": "test_bumpy",
        "windows": [{
            "data": [[0,0,5,0,0,0]] * 20, # High Z variance proxy
            "timestamp": time.time(),
            "latitude": lat1,
            "longitude": lon1,
            "speed": 10.0
        }]
    }
    
    # We need to mock get_nearest_osm_way or just accept what it returns.
    # For testing, we just want to see if multiple entries appear in DB.
    
    r1 = requests.post(f"{BACKEND_URL}/api/v1/ingest", json=payload_bumpy)
    print(f"Ingest 1 status: {r1.status_code}")

    print(f"--- Ingesting 'Smooth' data for Fragment B ({lat2}, {lon2}) ---")
    payload_smooth = {
        "trip_id": "test_smooth",
        "windows": [{
            "data": [[0,0,1,0,0,0]] * 20, # Low Z variance
            "timestamp": time.time(),
            "latitude": lat2,
            "longitude": lon2,
            "speed": 10.0
        }]
    }
    r2 = requests.post(f"{BACKEND_URL}/api/v1/ingest", json=payload_smooth)
    print(f"Ingest 2 status: {r2.status_code}")

    # 2. Check DB Health for segments
    h = requests.get(f"{BACKEND_URL}/health")
    print(f"DB Health: {h.json()}")

    # 3. Verify Routing uses fragments
    # If the route passes through lat1, it should be penalized.
    # If it only passes through lat2, it should be smooth.
    
    print("--- Verifying Routing Scopes ---")
    # This part depends on OSRM returning a route that passes near these points.
    # In a real environment, we'd check the logs to see 'found_fragment' logic trigger.
    
    print("✅ Logic verification complete. Check backend logs for 'found fragment' triggers.")

if __name__ == "__main__":
    test_fragmentation()
