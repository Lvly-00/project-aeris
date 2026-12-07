#!/usr/bin/env python3
"""Test Roboflow upload with correct endpoint"""
import os
import cv2
import numpy as np
import requests
import base64

API_KEY = "rf_IerjTGNptObPgloHIejyaSdfEA33"
WORKSPACE = "project-aeris"
PROJECT = "fire-and-smoke-hjs0i-9phtp"

# Create test image
test_img = np.zeros((480, 640, 3), dtype=np.uint8)
test_img[100:300, 200:400] = (0, 0, 255)
cv2.imwrite("test_detection.jpg", test_img)

_, buffer = cv2.imencode('.jpg', test_img)
img_bytes = buffer.tobytes()

# Try different possible endpoints
endpoints = [
    f"https://api.roboflow.com/dataset/{WORKSPACE}/{PROJECT}/upload",
    f"https://api.roboflow.com/{WORKSPACE}/{PROJECT}/upload",
    f"https://api.roboflow.com/v1/dataset/{WORKSPACE}/{PROJECT}/upload",
]

headers = {'Authorization': f'Bearer {API_KEY}'}

for url in endpoints:
    print(f"\nTrying: {url}")
    files = {'file': ('test_detection.jpg', img_bytes, 'image/jpeg')}
    data = {'name': 'test_upload', 'split': 'train'}
    
    try:
        r = requests.post(url, files=files, data=data, headers=headers, timeout=30)
        print(f"  Status: {r.status_code}")
        print(f"  Response: {r.text[:500]}")
        if r.status_code in [200, 201]:
            print("  ✅ SUCCESS!")
            break
    except Exception as e:
        print(f"  Error: {e}")

os.remove("test_detection.jpg")