import sys
for mod in list(sys.modules.keys()):
    if 'app' in mod or 'decouple' in mod or 'config' in mod:
        del sys.modules[mod]

sys.path.insert(0, 'C:/Users/HP/Documents/Capstone/project-aeris/ai-service')
from app.config import BACKEND_API_URL, INTERNAL_API_KEY, AI_SERVICE_API_KEY
import requests

print('BACKEND_API_URL:', BACKEND_API_URL)
print('INTERNAL_API_KEY:', INTERNAL_API_KEY[:10] + '...' if INTERNAL_API_KEY else 'EMPTY')
print('AI_SERVICE_API_KEY:', AI_SERVICE_API_KEY[:10] + '...' if AI_SERVICE_API_KEY else 'EMPTY')

internal_key = INTERNAL_API_KEY or AI_SERVICE_API_KEY
print('Using key:', internal_key[:10] + '...' if internal_key else 'EMPTY')

# Test backend connectivity
base = BACKEND_API_URL.rsplit('/api', 1)[0]
print('Backend base:', base)

# Test camera lookup for camera ID 1
url = f"{base}/internal/cameras/1/"
headers = {"X-Internal-Key": internal_key}
print('Testing:', url)

try:
    r = requests.get(url, headers=headers, timeout=5)
    print('Status:', r.status_code)
    if r.status_code == 200:
        print('Response:', r.json())
    else:
        print('Error:', r.text)
except Exception as e:
    print('Connection error:', e)