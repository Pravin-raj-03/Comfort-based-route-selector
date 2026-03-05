import requests
import json

url = "http://localhost:8080/api/v1/route"
payload = {
    "start_lat": 12.9716,
    "start_lon": 77.5946,
    "end_lat": 12.9352,
    "end_lon": 77.6245
}

try:
    response = requests.post(url, json=payload, timeout=10)
    print(f"Status: {response.status_code}")
    data = response.json()
    best = data.get("best_comfort_route", {})
    print(f"Best Route Keys: {list(best.keys())}")
    if "legs" in best:
        legs = best["legs"]
        print(f"Number of legs: {len(legs)}")
        if len(legs) > 0:
            print(f"Steps in first leg: {len(legs[0].get('steps', []))}")
    else:
        print("CRITICAL: 'legs' missing from response!")
except Exception as e:
    print(f"Error: {e}")
