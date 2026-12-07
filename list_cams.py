import requests
r = requests.get('http://localhost:8005/cameras', 
    headers={'X-API-Key': 'enWHo8OtofqsunpfWq2C1pPkDpu4-oAS9SN3F6ehNS8'}, timeout=5)
data = r.json()
for cam in data:
    print('Camera {}: {}, detecting={}, fps={}, detection_count={}'.format(
        cam["camera_id"], cam["source"], cam["detecting"], cam["fps"], cam["detection_count"]))