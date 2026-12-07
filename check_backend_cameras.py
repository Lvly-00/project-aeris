import requests

try:
    r = requests.get('http://localhost:8000/api/cameras/', timeout=5)
    print('Cameras API:', r.status_code)
    if r.status_code == 200:
        data = r.json()
        for cam in data.get('results', data):
            print(f'  Camera {cam.get("id")}: {cam.get("name")}, active={cam.get("is_active")}')
except Exception as e:
    print('Error:', e)