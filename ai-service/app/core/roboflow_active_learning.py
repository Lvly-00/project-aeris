"""
Roboflow Active Learning Integration
Uploads detection evidence to Roboflow dataset for model retraining.
"""
import os
import json
import logging
import time
import requests
import cv2
import numpy as np
import base64
from typing import Optional, Dict, List
from datetime import datetime
from decouple import config
from ..models.yolo_detector import Detection

logger = logging.getLogger(__name__)


class RoboflowActiveLearning:
    def __init__(self):
        self.api_key = config('ROBOFLOW_API_KEY', default='')
        self.workspace = config('ROBOFLOW_WORKSPACE', default='')
        self.project = config('ROBOFLOW_PROJECT', default='')
        self.version = config('ROBOFLOW_VERSION', default='')
        self.upload_endpoint = config('ROBOFLOW_UPLOAD_ENDPOINT', default='https://api.roboflow.com')
        self.confidence_threshold = float(config('ROBOFLOW_CONFIDENCE_THRESHOLD', default='0.3'))
        self.min_upload_interval = int(config('ROBOFLOW_MIN_UPLOAD_INTERVAL', default='300'))  # seconds
        
        self._last_upload_time = 0
        self._pending_uploads = []
        self._max_retries = 3
        self._retry_delays = [1, 5, 15]  # seconds
        self._session = requests.Session()
        if self.api_key:
            self._session.headers.update({
                'Authorization': f'Bearer {self.api_key}',
            })
    
    def is_configured(self) -> bool:
        return bool(self.api_key and self.workspace and self.project)
    
    def should_upload(self, detection: Detection) -> bool:
        """Check if detection meets criteria for Roboflow upload"""
        if not self.is_configured():
            return False
        if detection.confidence < self.confidence_threshold:
            return False
        if detection.frame is None:
            return False
        return True
    
    def _encode_image(self, frame: np.ndarray) -> str:
        """Encode frame as base64 JPEG"""
        _, buffer = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 85])
        return base64.b64encode(buffer).decode('utf-8')
    
    def _create_annotation(self, detection: Detection, image_width: int, image_height: int) -> Dict:
        """Create Roboflow annotation format (YOLO format normalized)"""
        x1, y1, x2, y2 = detection.bbox
        
        # Convert to YOLO format (normalized center x, center y, width, height)
        center_x = (x1 + x2) / 2 / image_width
        center_y = (y1 + y2) / 2 / image_height
        width = (x2 - x1) / image_width
        height = (y2 - y1) / image_height
        
        # Map incident type to Roboflow class names (fire-and-smoke-hjs0i-9phtp has only fire, smoke)
        incident_to_class = {
            'Fire': 'fire',
            'Smoke': 'smoke',
            'Vehicle_Accident': None,  # Not in this Roboflow project
        }
        class_name = incident_to_class.get(detection.incident_type)
        
        if class_name is None:
            return None
        
        return {
            "class": class_name,
            "x": center_x,
            "y": center_y,
            "width": width,
            "height": height,
        }
    
    def upload_detection(self, detection: Detection, camera_info: Optional[Dict] = None, with_annotation: bool = False) -> bool:
        """Upload a single detection to Roboflow dataset with retries.
        
        Args:
            detection: The detection to upload
            camera_info: Optional camera metadata
            with_annotation: If True, include YOLO annotation. If False, upload raw image for manual labeling.
        """
        if not self.should_upload(detection):
            return False
        
        # Debug logging
        logger.info(f"[Roboflow] Upload triggered: camera={detection.camera_id}, type={detection.incident_type}, conf={detection.confidence:.2f}")
        
        # Prepare upload data
        try:
            image_base64 = self._encode_image(detection.frame)
            height, width = detection.frame.shape[:2]
            
            annotation = None
            if with_annotation:
                annotation = self._create_annotation(detection, width, height)
                if annotation is None:
                    return False
            
            project_id = self.project
            url = f"{self.upload_endpoint}/dataset/{project_id}/upload"
            
            from datetime import datetime
            batch_name = datetime.fromtimestamp(detection.timestamp).strftime('%Y-%m-%d')
            
            files = {
                'file': ('detection.jpg', base64.b64decode(image_base64), 'image/jpeg'),
            }
            
            data = {
                'name': f"camera_{detection.camera_id}_{int(detection.timestamp)}",
                'split': 'train',
                'batch_name': batch_name,
            }
            
            if annotation is not None:
                data['annotations'] = json.dumps([annotation])
            
        except Exception as e:
            logger.error(f"[Roboflow] Failed to prepare upload: {e}")
            return False
        
        # Retry with exponential backoff
        for attempt in range(self._max_retries):
            try:
                response = self._session.post(url, files=files, data=data, timeout=30)
                
                if response.status_code in [200, 201]:
                    label_type = "with annotation" if annotation else "raw (unlabeled)"
                    logger.info(f"[Roboflow] Uploaded {label_type} [batch: {batch_name}]: {detection.incident_type} from camera {detection.camera_id}")
                    return True
                elif response.status_code == 429:  # Rate limited
                    wait = self._retry_delays[attempt] if attempt < len(self._retry_delays) else 30
                    logger.warning(f"[Roboflow] Rate limited, waiting {wait}s before retry {attempt+1}/{self._max_retries}")
                    time.sleep(wait)
                    continue
                elif response.status_code >= 500:  # Server error
                    wait = self._retry_delays[attempt] if attempt < len(self._retry_delays) else 30
                    logger.warning(f"[Roboflow] Server error {response.status_code}, retry {attempt+1}/{self._max_retries} in {wait}s")
                    time.sleep(wait)
                    continue
                else:  # Client error (4xx) - don't retry
                    logger.warning(f"[Roboflow] Upload failed: {response.status_code} {response.text}")
                    return False
                    
            except requests.exceptions.Timeout:
                wait = self._retry_delays[attempt] if attempt < len(self._retry_delays) else 30
                logger.warning(f"[Roboflow] Timeout, retry {attempt+1}/{self._max_retries} in {wait}s")
                time.sleep(wait)
            except requests.exceptions.ConnectionError:
                wait = self._retry_delays[attempt] if attempt < len(self._retry_delays) else 30
                logger.warning(f"[Roboflow] Connection error, retry {attempt+1}/{self._max_retries} in {wait}s")
                time.sleep(wait)
            except Exception as e:
                logger.error(f"[Roboflow] Error uploading: {e}")
                if attempt < self._max_retries - 1:
                    wait = self._retry_delays[attempt] if attempt < len(self._retry_delays) else 30
                    time.sleep(wait)
                continue
        
        # All retries failed - queue for background retry
        logger.warning(f"[Roboflow] All retries failed, queuing for background retry: camera={detection.camera_id}")
        self._queue_for_retry(detection, camera_info, with_annotation)
        return False

    def _queue_for_retry(self, detection: Detection, camera_info: Optional[Dict], with_annotation: bool):
        """Queue failed upload for background retry."""
        # Store minimal data needed for retry
        retry_data = {
            'camera_id': detection.camera_id,
            'incident_type': detection.incident_type,
            'confidence': detection.confidence,
            'bbox': detection.bbox,
            'timestamp': detection.timestamp,
            'frame': detection.frame.copy() if detection.frame is not None else None,
            'camera_info': camera_info,
            'with_annotation': with_annotation,
            'retry_count': 0,
            'max_retries': 5,
        }
        self._pending_uploads.append(retry_data)
        logger.info(f"[Roboflow] Queued upload for retry (queue size: {len(self._pending_uploads)})")

    def _process_retry_queue(self) -> int:
        """Process queued uploads with exponential backoff."""
        if not self._pending_uploads:
            return 0
        
        uploaded = 0
        remaining = []
        
        for item in self._pending_uploads:
            if item['frame'] is None:
                continue
            
            # Create a detection object from queued data
            detection = Detection(
                camera_id=item['camera_id'],
                incident_type=item['incident_type'],
                confidence=item['confidence'],
                bbox=item['bbox'],
                timestamp=item['timestamp'],
                frame=item['frame'],
            )
            
            # Try upload
            if self.upload_detection(detection, item['camera_info'], item['with_annotation']):
                uploaded += 1
            else:
                item['retry_count'] += 1
                if item['retry_count'] < item['max_retries']:
                    remaining.append(item)
                else:
                    logger.error(f"[Roboflow] Max retries exceeded, dropping: camera={item['camera_id']}")
        
        self._pending_uploads = remaining
        return uploaded

    def get_queue_status(self) -> Dict:
        """Get status of retry queue."""
        return {
            'queued': len(self._pending_uploads),
            'items': [
                {
                    'camera_id': item['camera_id'],
                    'incident_type': item['incident_type'],
                    'retry_count': item['retry_count'],
                }
                for item in self._pending_uploads
            ]
        }
    
    def batch_upload(self, detections: List[Detection], camera_info: Optional[Dict] = None) -> int:
        """Upload multiple detections in batch (more efficient)"""
        if not self.is_configured():
            return 0
        
        valid_detections = [d for d in detections if self.should_upload(d)]
        if not valid_detections:
            return 0
        
        uploaded = 0
        for detection in valid_detections:
            if self.upload_detection(detection, camera_info):
                uploaded += 1
        
        return uploaded
    
    def trigger_training(self) -> Optional[str]:
        """Trigger model training on Roboflow. Returns training job ID if successful."""
        if not self.is_configured():
            return None
        
        try:
            url = f"{self.upload_endpoint}/train/{self.workspace}/{self.project}"
            response = self._session.post(url, timeout=60)
            
            if response.status_code in [200, 201]:
                result = response.json()
                job_id = result.get('job_id') or result.get('id')
                logger.info(f"Triggered Roboflow training job: {job_id}")
                return job_id
            else:
                logger.warning(f"Failed to trigger training: {response.status_code} {response.text}")
                return None
                
        except Exception as e:
            logger.error(f"Error triggering Roboflow training: {e}")
            return None
    
    def get_training_status(self, job_id: str) -> Optional[Dict]:
        """Check training job status"""
        if not self.is_configured():
            return None
        
        try:
            url = f"{self.upload_endpoint}/train/{self.workspace}/{self.project}/{job_id}"
            response = self._session.get(url, timeout=30)
            
            if response.status_code == 200:
                return response.json()
            return None
            
        except Exception as e:
            logger.error(f"Error checking training status: {e}")
            return None
    
    def download_model(self, version: Optional[str] = None, dest_path: Optional[str] = None) -> Optional[str]:
        """Download trained model weights from Roboflow"""
        if not self.is_configured():
            return None
        
        version = version or self.version
        if not version:
            logger.warning("No version specified for model download")
            return None
        
        try:
            url = f"{self.upload_endpoint}/model/{self.workspace}/{self.project}/{version}/download"
            params = {'format': 'yolov11'}
            response = self._session.get(url, params=params, timeout=120, stream=True)
            
            if response.status_code == 200:
                if dest_path is None:
                    dest_path = config('YOLO_MODEL_PATH', default='yolo11n.pt')
                
                with open(dest_path, 'wb') as f:
                    for chunk in response.iter_content(chunk_size=8192):
                        f.write(chunk)
                
                logger.info(f"Downloaded model to {dest_path}")
                return dest_path
            else:
                logger.warning(f"Failed to download model: {response.status_code} {response.text}")
                return None
                
        except Exception as e:
            logger.error(f"Error downloading model: {e}")
            return None


# Global instance
_roboflow_al = None


def get_roboflow_active_learning() -> RoboflowActiveLearning:
    global _roboflow_al
    if _roboflow_al is None:
        _roboflow_al = RoboflowActiveLearning()
    return _roboflow_al