import requests
import numpy as np
import time
import json
from pathlib import Path

BASE_URL = "http://localhost:8080/api/v1"

def simulate_mobile_trip():
    # 1. Load some sensor windows
    data_path = Path("c:/Users/pravin raj/OneDrive/Desktop/comfort-based-road-selector/ml-pipeline/training/processed_data.npz")
    if not data_path.exists():
        print("Processed data not found. Run preprocessor first.")
        return
        
    data = np.load(data_path)
    X = data['X']
    
    # 2. Define a simulated route in Bangalore, India (MG Road Area)
    route = [
        {"lat": 12.9745, "lon": 77.6111, "name": "MG Road"},
        {"lat": 12.9755, "lon": 77.6155, "name": "Cubbon Road"},
        {"lat": 12.9733, "lon": 77.6117, "name": "Brigade Road"}
    ]
    
    print(f"Starting simulated trip for {len(route)} segments...")
    
    trip_id = f"trip_{int(time.time())}"
    way_ids = []
    
    for i, point in enumerate(route):
        # Alternate good and bad windows to see variety
        window_idx = 0 if i % 2 == 0 else 203 
        window_data = X[window_idx].tolist()
        
        payload = {
            "trip_id": trip_id,
            "windows": [
                {
                    "data": window_data,
                    "timestamp": time.time(),
                    "latitude": point["lat"],
                    "longitude": point["lon"],
                    "speed": 8.0,
                    "heading": 90.0
                }
            ]
        }
        
        print(f"Sending window {i+1} at {point['lat']}, {point['lon']}...")
        try:
            resp = requests.post(f"{BASE_URL}/ingest", json=payload)
            if resp.status_code == 200:
                res = resp.json()
                result = res["results"][0]
                print(f"  Matched Road: {result['road_name']} (ID: {result['way_id']})")
                print(f"  Comfort Score: {result['comfort_score']:.4f}")
                if result['way_id'] != "Unknown":
                    way_ids.append(result['way_id'])
            else:
                print(f"  Error: {resp.status_code} - {resp.text}")
        except Exception as e:
            print(f"  Connection error: {e}")
            
        time.sleep(1)
        
    print("\nTrip complete. Testing Route Classification...")
    if not way_ids:
        print("No way IDs matched. Using mock IDs for classification test.")
        way_ids = ["4634426", "4634427"] # Mock OSM Way IDs
        
    try:
        class_resp = requests.post(f"{BASE_URL}/classify", json={"way_ids": way_ids})
        if class_resp.status_code == 200:
            print("Classification Result:")
            print(json.dumps(class_resp.json(), indent=2))
        else:
            print(f"Error classifying route: {class_resp.status_code}")
    except Exception as e:
        print(f"Connection error: {e}")
    try:
        resp = requests.get(f"{BASE_URL}/scores")
        if resp.status_code == 200:
            print(json.dumps(resp.json(), indent=2))
        else:
            print(f"Error fetching scores: {resp.status_code}")
    except Exception as e:
        print(f"Connection error: {e}")

if __name__ == "__main__":
    simulate_mobile_trip()
