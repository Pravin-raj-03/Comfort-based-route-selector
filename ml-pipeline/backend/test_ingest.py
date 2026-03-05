import requests
import json

payload = {
    'trip_id': 'test_trip',
    'windows': [{
        'data': [[0.0, -0.98, 0.2, 0.0, 0.0, 0.0]] * 20, 
        'timestamp': 123456789.0, 
        'latitude': 40.46, 
        'longitude': -79.93
    }]
}

try:
    r = requests.post('http://localhost:8080/api/v1/ingest', json=payload, timeout=5)
    print(json.dumps(r.json(), indent=2))
except Exception as e:
    print(f"Error: {e}")
