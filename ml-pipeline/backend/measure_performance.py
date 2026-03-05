import requests
import time
import json

url = "http://localhost:8080/api/v1/route"
payload = {
    "start_lat": 12.9716,
    "start_lon": 77.5946,
    "end_lat": 12.9352,
    "end_lon": 77.6245
}

print(f"Testing route calculation for {payload['start_lat']},{payload['start_lon']} to {payload['end_lat']},{payload['end_lon']}...")

start = time.time()
try:
    response = requests.post(url, json=payload, timeout=30)
    elapsed = time.time() - start
    print(f"Status: {response.status_code}")
    print(f"Time taken: {elapsed:.4f} seconds")
    
    if response.status_code == 200:
        data = response.json()
        best = data.get("best_comfort_route", {})
        print(f"Comfort Score: {best.get('comfort_score')}")
        print(f"Data Points: {best.get('data_points')}")
except Exception as e:
    print(f"Error: {e}")
