"""
Detection, configuration, incident, and recommendation routes.
All endpoints require X-API-Key authentication.
"""
import time
import cv2
import numpy as np
from typing import List
from fastapi import APIRouter, Depends, HTTPException, File, UploadFile, Form

from ..core.security import require_api_key
from ..core.camera_manager import CameraManager
from ..core.model_registry import ModelRegistry
from ..core.incident_generator import IncidentGenerator
from ..core.recommendation_engine import RecommendationEngine
from ..core.roboflow_active_learning import get_roboflow_active_learning
from ..models.yolo_detector import Detection
from ..schemas.requests import (
    DetectionResponse,
    IncidentCreateRequest,
    IncidentCreateResponse,
    ConfigUpdateRequest,
    ConfigResponse,
)
from ..config import FRAME_SKIP, DETECTION_FPS

router = APIRouter(tags=["detection"])

_manager = CameraManager()
_model_registry = ModelRegistry()
_incident_generator = IncidentGenerator()
_recommendation_engine = RecommendationEngine()


# ── Detection ─────────────────────────────────────────────────────────────────

def _detection_list_from_cache(camera_id: int) -> List[dict]:
    cached = _manager.get_detection(camera_id)
    if cached is None:
        return []
    return [
        {
            "camera_id": d.camera_id,
            "incident_type": d.incident_type,
            "confidence": d.confidence,
            "bbox": d.bbox,
            "timestamp": d.timestamp,
            "crowd_size": getattr(d, "crowd_size", None),
        }
        for d in cached.detections
    ]


@router.get("/cameras/{camera_id}/detect")
def detect_on_camera(camera_id: int, _: str = Depends(require_api_key)):
    """Return the latest cached detection for a camera (zero inference time)."""
    _manager.try_auto_register(camera_id)
    if _manager.detector is None:
        raise HTTPException(status_code=503, detail="Detection model not loaded")
    if not _manager.detection_enabled:
        return []
    return _detection_list_from_cache(camera_id)


@router.post("/detect/frame")
async def detect_frame(
    file: UploadFile = File(...),
    camera_id: int = Form(...),
    _: str = Depends(require_api_key),
):
    """
    Upload a frame for detection (HTTP/MP4 cameras).

    The frame is pushed into the camera's detection worker buffer.
    Returns the latest cached detection — no YOLO runs in the request handler.
    """
    if camera_id <= 0:
        raise HTTPException(status_code=400, detail="Valid camera_id (> 0) is required")
    if _manager.detector is None:
        raise HTTPException(status_code=503, detail="Detection model not loaded")

    contents = await file.read()
    nparr = np.frombuffer(contents, np.uint8)
    frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    if frame is None:
        raise HTTPException(status_code=400, detail="Invalid image file")

    _manager.try_auto_register(camera_id)
    _manager.upload_frame(camera_id, frame)

    if not _manager.detection_enabled:
        return []

    upload_time = time.time()
    cached = _manager.cache.wait_for_update(camera_id, after_timestamp=upload_time, timeout=1.0)
    if cached is None:
        cached = _manager.get_detection(camera_id)
    if cached is None:
        return []

    return [
        DetectionResponse(
            camera_id=d.camera_id,
            incident_type=d.incident_type,
            confidence=d.confidence,
            bbox=d.bbox,
            timestamp=d.timestamp,
            crowd_size=getattr(d, "crowd_size", None),
        )
        for d in cached.detections
    ]


# ── Incidents & Recommendations ───────────────────────────────────────────────

@router.post("/incidents/create", response_model=IncidentCreateResponse)
def create_incident(request: IncidentCreateRequest, _: str = Depends(require_api_key)):
    """Create an incident from detection data via the backend API."""
    try:
        detection = Detection(
            camera_id=0,
            incident_type=request.incident_type,
            confidence=request.confidence_score,
            bbox=[0, 0, 100, 100],
            timestamp=time.time(),
        )
        incident_id = _incident_generator.create_incident(detection)
        if incident_id:
            return IncidentCreateResponse(
                incident_id=incident_id, detection_id=None,
                success=True, message="Incident created successfully",
            )
        return IncidentCreateResponse(
            incident_id=None, detection_id=None,
            success=False, message="Failed to create incident",
        )
    except Exception as exc:
        return IncidentCreateResponse(
            incident_id=None, detection_id=None,
            success=False, message=str(exc),
        )


@router.post("/recommendations/generate")
def generate_recommendations(request: IncidentCreateRequest, _: str = Depends(require_api_key)):
    """Generate response recommendations for an incident."""
    incident_data = {
        "id": request.incident_id,
        "incident_type": request.incident_type,
        "severity": request.severity,
        "confidence_score": request.confidence_score,
        "duration": request.duration,
        "crowd_size": request.crowd_size,
        "location_lat": request.location_lat,
        "location_lng": request.location_lng,
    }
    recs = _recommendation_engine.generate_recommendations(incident_data)
    return {"incident_id": request.incident_id, "recommendations": recs, "count": len(recs)}


# ── Configuration ─────────────────────────────────────────────────────────────

@router.get("/config", response_model=ConfigResponse)
def get_config(_: str = Depends(require_api_key)):
    """Get current AI service configuration."""
    cf = _manager.confidence_filter
    return ConfigResponse(
        confidence_threshold=_model_registry.get_conf_threshold(),
        iou_threshold=_model_registry.get_iou_threshold(),
        frame_skip=FRAME_SKIP,
        detection_fps=DETECTION_FPS,
        type_thresholds={
            t: cf.get_type_threshold(t)
            for t in ["Fire", "Smoke", "Vehicle_Accident"]
        },
        detection_enabled=_manager.detection_enabled,
    )


@router.post("/config")
def update_config(request: ConfigUpdateRequest, _: str = Depends(require_api_key)):
    """Update AI service configuration at runtime."""
    from ..core import config_store

    if request.confidence_threshold is not None:
        _model_registry.set_conf_threshold(request.confidence_threshold)
        if _manager.detector:
            _manager.detector.confidence_threshold = request.confidence_threshold
    if request.iou_threshold is not None:
        _model_registry.set_iou_threshold(request.iou_threshold)
    if request.type_thresholds:
        for inc_type, threshold in request.type_thresholds.items():
            _manager.confidence_filter.set_type_threshold(inc_type, threshold)
    if request.detection_enabled is not None:
        _manager.set_detection_enabled(request.detection_enabled)

    # Persist the resulting config so it survives a service restart.
    config_store.save(
        confidence_threshold=_model_registry.get_conf_threshold(),
        type_thresholds={
            t: _manager.confidence_filter.get_type_threshold(t)
            for t in config_store.INCIDENT_TYPES
        },
        detection_enabled=_manager.detection_enabled,
    )
    return {"status": "updated", "detection_enabled": _manager.detection_enabled}


# ── Roboflow Active Learning ────────────────────────────────────────────────────


@router.post("/roboflow/train")
def trigger_roboflow_training(_: str = Depends(require_api_key)):
    """Trigger model retraining on Roboflow with uploaded active learning data."""
    roboflow = get_roboflow_active_learning()
    if not roboflow.is_configured():
        raise HTTPException(status_code=400, detail="Roboflow not configured")
    
    job_id = roboflow.trigger_training()
    if job_id:
        return {"status": "training_started", "job_id": job_id}
    raise HTTPException(status_code=500, detail="Failed to start training")


@router.get("/roboflow/train/{job_id}")
def get_roboflow_training_status(job_id: str, _: str = Depends(require_api_key)):
    """Check status of a Roboflow training job."""
    roboflow = get_roboflow_active_learning()
    if not roboflow.is_configured():
        raise HTTPException(status_code=400, detail="Roboflow not configured")
    
    status = roboflow.get_training_status(job_id)
    if status:
        return status
    raise HTTPException(status_code=404, detail="Training job not found")


@router.post("/roboflow/download-model")
def download_roboflow_model(version: str = "", _: str = Depends(require_api_key)):
    """Download trained model weights from Roboflow and reload detector."""
    roboflow = get_roboflow_active_learning()
    if not roboflow.is_configured():
        raise HTTPException(status_code=400, detail="Roboflow not configured")
    
    model_path = roboflow.download_model(version=version or None)
    if model_path:
        # Reload the model in the registry
        from ..core.model_registry import ModelRegistry
        _model_registry.reload_model(model_path)
        return {"status": "model_updated", "path": model_path}
    raise HTTPException(status_code=500, detail="Failed to download model")


@router.get("/roboflow/status")
def get_roboflow_status(_: str = Depends(require_api_key)):
    """Check Roboflow active learning configuration status."""
    roboflow = get_roboflow_active_learning()
    return {
        "configured": roboflow.is_configured(),
        "workspace": roboflow.workspace,
        "project": roboflow.project,
        "version": roboflow.version,
    }


@router.get("/roboflow/queue")
def get_roboflow_queue(_: str = Depends(require_api_key)):
    """Get Roboflow upload retry queue status."""
    roboflow = get_roboflow_active_learning()
    if not roboflow.is_configured():
        raise HTTPException(status_code=400, detail="Roboflow not configured")
    return roboflow.get_queue_status()


@router.post("/roboflow/retry")
def retry_roboflow_queue(_: str = Depends(require_api_key)):
    """Process Roboflow upload retry queue."""
    roboflow = get_roboflow_active_learning()
    if not roboflow.is_configured():
        raise HTTPException(status_code=400, detail="Roboflow not configured")
    uploaded = roboflow._process_retry_queue()
    return {"processed": uploaded, "remaining": len(roboflow._pending_uploads)}


