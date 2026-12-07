import requests
# List recent images
r = requests.get('https://api.roboflow.com/project-aeris/fire-and-smoke-hjs0i-9phtp/images', headers={'Authorization': 'Bearer xNYIpKOCpQW3jQA8TEHN'})
print('Status:', r.status_code)
if r.status_code == 200:
    data = r.json()
    print('Total:', len(data.get('images', [])))
    for img in data.get('images', [])[-5:]:
        print(f"  {img.get('name')} - split: {img.get('split')} - annotated: {img.get('annotated')}")