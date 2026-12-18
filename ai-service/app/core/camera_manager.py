"""
Camera Manager - Singleton that manages the full lifecycle of cameras.
Orchestrates FrameReaders, DetectionWorkers, and the DetectionCache.
API endpoints never touch YOLO directly; they go through CameraManager.
"""
import logging
import threading
import time
from typing import Dict, List, Optional
from dataclasses import dataclass
from enum import Enum

import requests as http_requests

from ..config import (
    AI_SERVICE_API_KEY,
    BACKEND_API_URL,
    FRAME_SKIP,
    DETECTION_FPS,
    INTERNAL_API_KEY,
)
from ..pipeline.frame_reader import FrameReader, ReaderState
from ..pipeline.detection_worker import DetectionWorker
from ..core.detection_cache import DetectionCache, CachedDetection
from ..core.model_registry import ModelRegistry
from ..core.incident_pusher import IncidentPusher
from ..models.yolo_detector import YOLODetector
from ..models.fire_detector import SimpleFireDetector
from ..models.accident_detector import AccidentDetector
from ..core.confidence_filter import ConfidenceFilter

logger = logging.getLogger(__name__)

# A camera whose backend lookup keeps failing is not re-fetched on every frame
# poll (~33ms) — that would turn one bad camera into load on the whole service.
# After a failed auto-register, wait this long before trying the backend again.
AUTO_REGISTER_BACKOFF_S = 30.0


class CameraStatus(Enum):
    REGISTERED = "registered"
    CONNECTING = "connecting"
    CONNECTED = "connected"
    DETECTING = "detecting"
    PAUSED = "paused"
    DISCONNECTED = "disconnected"
    ERROR = "error"


@dataclass
class CameraState:
    """Internal state for a single managed camera."""
    camera_id: int
    source: str
    stream_type: str
    status: CameraStatus
    frame_reader: FrameReader
    detection_worker: DetectionWorker
    registered_at: float


class CameraManager:
    """Singleton manager for all camera operations.

    Provides register / deregister / pause / resume / restart /
    update lifecycle, frame access, and detection cache access.
    All camera threads (frame readers + detection workers) are
    managed internally — API code never spawns threads directly.
    """

    _instance = None
    _class_lock = threading.Lock()

    def __new__(cls):
        if cls._instance is None:
            with cls._class_lock:
                if cls._instance is None:
                    cls._instance = super().__new__(cls)
                    cls._instance._initialized = False
        return cls._instance

    def __init__(self):
        if self._initialized:
            return
        self._initialized = True

        self._cameras: Dict[int, CameraState] = {}
        self._cameras_lock = threading.RLock()

        # Shared detection components (model is singleton)
        model_loader = ModelRegistry()
        model = model_loader.get_model()
        self._detector: Optional[YOLODetector] = (
            YOLODetector(model, model_loader.get_conf_threshold()) if model else None
        )
        self._fire_detector = SimpleFireDetector()
        self._accident_detector = AccidentDetector()
        self._confidence_filter = ConfidenceFilter()
        self._cache = DetectionCache()
        self._incident_pusher = IncidentPusher()
        self._detection_enabled = True

        # Auto-registration bookkeeping
        self._auto_registered: set = set()
        self._auto_register_locks: Dict[int, threading.Lock] = {}
        self._auto_register_lock = threading.Lock()
        # When each camera's last auto-register attempt failed, for backoff.
        self._auto_register_failed_at: Dict[int, float] = {}

        # Why each camera last failed to produce a frame, kept even for cameras
        # that never registered. The frame route reports this so the operator
        # learns the real cause instead of being told the file is unreadable.
        self._last_errors: Dict[int, dict] = {}
        self._errors_lock = threading.Lock()

        # Cameras whose MP4 feeder thread is already looping their file.
        self._mp4_feeders: set = set()
        self._feeders_lock = threading.Lock()

        logger.info(
            "CameraManager initialised (detector=%s, accident_detector=%s)",
            "ready" if self._detector else "not loaded",
            "ready" if self._accident_detector.is_loaded else "not loaded",
        )

    # ------------------------------------------------------------------
    # Properties
    # ------------------------------------------------------------------

    @property
    def cache(self) -> DetectionCache:
        return self._cache

    @property
    def detector(self) -> Optional[YOLODetector]:
        return self._detector

    @property
    def confidence_filter(self) -> ConfidenceFilter:
        return self._confidence_filter

    @property
    def detection_enabled(self) -> bool:
        return self._detection_enabled

    def set_detection_enabled(self, enabled: bool) -> None:
        self._detection_enabled = bool(enabled)
        logger.info("AI detection %s globally", "enabled" if self._detection_enabled else "disabled")

    # ------------------------------------------------------------------
    # Camera lifecycle
    # ------------------------------------------------------------------

    def register_camera(self, camera_id: int, source: str, stream_type: str = "RTSP") -> bool:
        """Register a camera and start its frame reader + detection worker."""
        with self._cameras_lock:
            if camera_id in self._cameras:
                logger.info("Camera %d: Re-registering (stopping old instance)", camera_id)
                self._stop_camera_locked(camera_id)

            frame_reader = FrameReader(camera_id, source, stream_type)
            detection_worker = DetectionWorker(
                camera_id=camera_id,
                frame_reader=frame_reader,
                cache=self._cache,
                detector=self._detector,
                fire_detector=self._fire_detector,
                accident_detector=self._accident_detector,
                confidence_filter=self._confidence_filter,
                incident_pusher=self._incident_pusher,
                is_detection_enabled=lambda: self._detection_enabled,
            )
            state = CameraState(
                camera_id=camera_id,
                source=source,
                stream_type=stream_type,
                status=CameraStatus.CONNECTING,
                frame_reader=frame_reader,
                detection_worker=detection_worker,
                registered_at=time.time(),
            )
            self._cameras[camera_id] = state

        # Start threads outside the lock to avoid deadlocks
        frame_reader.start()
        detection_worker.start()

        # An MP4 frame reader waits for uploaded frames, so the file has to be
        # pumped in by a feeder. Registering the camera is the only thing the
        # API and the frontend do, so start it here rather than only on the
        # backend-lookup path.
        if stream_type == "MP4":
            self._start_mp4_feeder(camera_id, source)

        with self._cameras_lock:
            if camera_id in self._cameras:
                self._cameras[camera_id].status = CameraStatus.DETECTING

        self.set_camera_error(camera_id, None)
        logger.info("Camera %d: Registered and started", camera_id)
        return True

    def deregister_camera(self, camera_id: int):
        """Remove a camera and stop all associated threads."""
        with self._cameras_lock:
            self._stop_camera_locked(camera_id)
            self._cameras.pop(camera_id, None)
        self._cache.remove(camera_id)
        self._auto_register_failed_at.pop(camera_id, None)
        # Remove negative cache so camera can be re-registered if re-added to backend
        if self._auto_register_failed_at.get(camera_id) == -1:
            self._auto_register_failed_at.pop(camera_id, None)
        logger.info("Camera %d: Deregistered", camera_id)

    def pause_camera(self, camera_id: int):
        """Pause detection for a camera (frame reading continues)."""
        with self._cameras_lock:
            state = self._cameras.get(camera_id)
            if state:
                state.detection_worker.pause()
                state.status = CameraStatus.PAUSED

    def resume_camera(self, camera_id: int):
        """Resume detection for a camera."""
        with self._cameras_lock:
            state = self._cameras.get(camera_id)
            if state:
                state.detection_worker.resume()
                state.status = CameraStatus.DETECTING

    def restart_camera(self, camera_id: int) -> bool:
        """Stop then restart a camera with its existing configuration."""
        source = None
        stream_type = None
        with self._cameras_lock:
            state = self._cameras.get(camera_id)
            if state:
                source = state.source
                stream_type = state.stream_type
                self._stop_camera_locked(camera_id)
                del self._cameras[camera_id]

        if source is not None:
            return self.register_camera(camera_id, source, stream_type)
        return False

    def update_camera(self, camera_id: int, new_source: str, new_stream_type: str = "RTSP") -> bool:
        """Update camera configuration safely (stop → update → restart)."""
        with self._cameras_lock:
            state = self._cameras.get(camera_id)
            if state:
                self._stop_camera_locked(camera_id)
                del self._cameras[camera_id]
        return self.register_camera(camera_id, new_source, new_stream_type)

    # ------------------------------------------------------------------
    # Frame upload (for HTTP/MP4 cameras via /detect/frame)
    # ------------------------------------------------------------------

    def upload_frame(self, camera_id: int, frame) -> bool:
        """Push a frame into the camera's frame reader buffer."""
        with self._cameras_lock:
            state = self._cameras.get(camera_id)
        if state is None:
            return False
        state.frame_reader.upload_frame(frame)
        return True

    # ------------------------------------------------------------------
    # Auto-registration from Django backend
    # ------------------------------------------------------------------

    def try_auto_register(self, camera_id: int) -> bool:
        """Auto-register a camera by fetching its RTSP URL from Django."""
        if camera_id in self._auto_registered:
            return True
        if camera_id in self._cameras:
            with self._auto_register_lock:
                self._auto_registered.add(camera_id)
            return True

        # Skip the backend round-trip while a recent attempt is still cooling
        # down, so a broken camera does not hammer Django on every frame poll.
        failed_at = self._auto_register_failed_at.get(camera_id)
        if failed_at is not None and (time.time() - failed_at) < AUTO_REGISTER_BACKOFF_S:
            return False

        # If we previously got a 404, don't retry (camera was deleted from backend)
        if self._auto_register_failed_at.get(camera_id) == -1:
            return False

        with self._auto_register_lock:
            if camera_id in self._auto_registered:
                return True
            if camera_id not in self._auto_register_locks:
                self._auto_register_locks[camera_id] = threading.Lock()

        cam_lock = self._auto_register_locks[camera_id]
        with cam_lock:
            if camera_id in self._auto_registered:
                return True
            try:
                url = f"{BACKEND_API_URL.rsplit('/api', 1)[0]}/internal/cameras/{camera_id}/"
                # Use the config-loaded key (reads from .env via python-decouple)
                internal_key = INTERNAL_API_KEY or AI_SERVICE_API_KEY
                resp = http_requests.get(
                    url,
                    headers={"X-Internal-Key": internal_key},
                    timeout=5,
                )
                if resp.status_code == 404:
                    # Camera deleted from backend - permanently mark as failed (negative cache)
                    # Also deregister if it was already registered
                    if camera_id in self._cameras:
                        logger.info("Camera %d: Deleted from backend, deregistering", camera_id)
                        self.deregister_camera(camera_id)
                    self._auto_register_failed_at[camera_id] = -1
                    self.set_camera_error(
                        camera_id,
                        "Camera not found in backend (deleted)",
                    )
                    logger.info("Camera %d: Not found in backend (deleted), will not retry", camera_id)
                    return False
                if resp.status_code != 200:
                    self.set_camera_error(
                        camera_id,
                        f"Camera lookup failed: the Aeris backend returned HTTP {resp.status_code}",
                    )
                    self._auto_register_failed_at[camera_id] = time.time()
                    return False
                cam = resp.json()
                # Django's CameraInfoView returns "stream_url" (internal.py).
                # Accept "rtsp_url" as a legacy alias.
                rtsp_url = cam.get("stream_url") or cam.get("rtsp_url") or ""
                stream_type = (cam.get("stream_type") or "RTSP").upper()
                if not cam.get("is_active", True):
                    self.set_camera_error(
                        camera_id, "This camera is marked inactive, so nothing is reading it",
                    )
                    logger.info("Camera %d: inactive, skipping auto-register", camera_id)
                    self._auto_register_failed_at[camera_id] = time.time()
                    return False
                if not rtsp_url:
                    self.set_camera_error(
                        camera_id, "This camera has no saved source path to read",
                    )
                    logger.warning(
                        "Camera %d: internal API returned no stream_url (keys=%s)",
                        camera_id, sorted(cam.keys()),
                    )
                    self._auto_register_failed_at[camera_id] = time.time()
                    return False
                success = self.register_camera(camera_id, rtsp_url, stream_type)
                if success:
                    with self._auto_register_lock:
                        self._auto_registered.add(camera_id)
                    self._auto_register_failed_at.pop(camera_id, None)
                    self.set_camera_error(camera_id, None)
                    logger.info("Camera %d: Auto-registered (%s, type=%s)", camera_id, rtsp_url, stream_type)
                else:
                    self._auto_register_failed_at[camera_id] = time.time()
                return success
            except Exception as e:
                self.set_camera_error(
                    camera_id, f"Could not reach the Aeris backend to look up this camera: {e}",
                )
                self._auto_register_failed_at[camera_id] = time.time()
                logger.warning("Camera %d: Auto-register failed: %s", camera_id, e)
                return False

    # ------------------------------------------------------------------
    # Accessors
    # ------------------------------------------------------------------

    def get_frame(self, camera_id: int):
        """Get the latest frame from a camera."""
        with self._cameras_lock:
            state = self._cameras.get(camera_id)
        if state is None:
            return None
        return state.frame_reader.get_frame()

    def get_jpeg(self, camera_id: int) -> Optional[bytes]:
        """Get the latest JPEG frame from a camera."""
        with self._cameras_lock:
            state = self._cameras.get(camera_id)
        if state is None:
            return None
        return state.frame_reader.get_jpeg()

    def _start_mp4_feeder(self, camera_id: int, source: str) -> None:
        """Loop an MP4 file into the camera's frame buffer (one thread per camera)."""
        with self._feeders_lock:
            if camera_id in self._mp4_feeders:
                return
            self._mp4_feeders.add(camera_id)

        from ..core.mp4_feeder import start_mp4_feeder

        threading.Thread(
            target=start_mp4_feeder,
            args=(camera_id, source, self),
            name=f"mp4-feeder-{camera_id}",
            daemon=True,
        ).start()

    def set_camera_error(self, camera_id: int, message: Optional[str], kind: str = "service") -> None:
        """Remember (or clear) why a camera is not producing frames.

        kind is "file" when the source file itself could not be read, and
        "service" when the AI service could not do its job (unreachable
        backend, failed lookup). The operator must not see the two confused.
        """
        with self._errors_lock:
            if message:
                self._last_errors[camera_id] = {"message": message, "kind": kind}
            else:
                self._last_errors.pop(camera_id, None)

    def get_camera_error(self, camera_id: int) -> Optional[dict]:
        """Last failure reason for a camera, or None if it is not failing."""
        with self._errors_lock:
            return self._last_errors.get(camera_id)

    def get_detection(self, camera_id: int) -> Optional[CachedDetection]:
        """Get the latest cached detection for a camera."""
        return self._cache.get(camera_id)

    def get_camera_status(self, camera_id: int) -> Optional[dict]:
        """Return detailed status dict for a single camera."""
        with self._cameras_lock:
            state = self._cameras.get(camera_id)
        if state is None:
            return None

        fr = state.frame_reader
        dw = state.detection_worker
        return {
            "camera_id": camera_id,
            "source": state.source,
            "stream_type": state.stream_type,
            "status": state.status.value,
            "error": self.get_camera_error(camera_id),
            "connected": fr.state == ReaderState.RUNNING,
            "detecting": dw.is_running and not dw.is_paused,
            "fps": round(fr.fps, 1),
            "resolution": f"{fr.width}x{fr.height}",
            "frame_count": fr.frame_count,
            "last_frame_time": fr.last_frame_time,
            "detection_count": dw.inference_count,
            "avg_inference_time_ms": round(dw.avg_inference_time_ms, 1),
            "last_detection_time": dw.last_inference_time,
            "registered_at": state.registered_at,
        }

    def get_all_cameras(self) -> List[dict]:
        """Return status dicts for all registered cameras."""
        with self._cameras_lock:
            ids = list(self._cameras.keys())
        return [self.get_camera_status(cid) for cid in ids]

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    def _stop_camera_locked(self, camera_id: int):
        """Stop a camera's threads (must hold _cameras_lock)."""
        state = self._cameras.get(camera_id)
        if state is None:
            return
        try:
            state.detection_worker.stop()
        except Exception as e:
            logger.error("Camera %d: Error stopping detection worker: %s", camera_id, e)
        try:
            state.frame_reader.stop()
        except Exception as e:
            logger.error("Camera %d: Error stopping frame reader: %s", camera_id, e)

    def shutdown(self):
        """Gracefully stop all cameras."""
        logger.info("CameraManager: Shutting down all cameras...")
        with self._cameras_lock:
            for camera_id in list(self._cameras.keys()):
                self._stop_camera_locked(camera_id)
            self._cameras.clear()
        self._cache.clear()
        logger.info("CameraManager: Shutdown complete")
