"""
Frame access routes — intentionally unauthenticated.

/cameras/{id}/frame  is polled by the frontend canvas every ~33 ms.
/stream/{id}/video   is an MJPEG stream consumed by the frontend.
Adding auth here would require every <img> and canvas fetch to carry a header,
which is not feasible for browser media elements.
Network-level access control (nginx, Docker network) is the guard instead.
"""
import asyncio
import time
from fastapi import APIRouter, HTTPException
from fastapi.responses import Response, StreamingResponse

from ..core.camera_manager import CameraManager

router = APIRouter(tags=["frames"])

_manager = CameraManager()


@router.get("/cameras/{camera_id}/frame")
async def get_camera_frame(camera_id: int):
    """Return the latest JPEG frame for a camera (no auth — canvas polling)."""
    # try_auto_register does a blocking HTTP lookup; run it in a worker thread so
    # one slow/unreachable camera cannot stall the event loop for every feed.
    await asyncio.to_thread(_manager.try_auto_register, camera_id)
    jpeg = _manager.get_jpeg(camera_id)
    if jpeg is None:
        for _ in range(10):
            await asyncio.sleep(0.2)
            jpeg = _manager.get_jpeg(camera_id)
            if jpeg is not None:
                break
    if jpeg is None:
        # Say *why*: the frontend is only allowed to blame the file when the
        # service says the file is the problem; otherwise it must report the
        # service (backend lookup failed, file not found…) as the cause.
        error = _manager.get_camera_error(camera_id) or {}
        raise HTTPException(
            status_code=404,
            detail={
                "message": "No frame available",
                "reason": error.get("message")
                or "No frames for this camera yet (it may still be starting)",
                "reason_kind": error.get("kind") or "service",
            },
        )
    return Response(content=jpeg, media_type="image/jpeg")


@router.get("/stream/{camera_id}/video")
def stream_video(camera_id: int):
    """MJPEG stream for a camera (no auth — consumed as <img src>)."""
    _manager.try_auto_register(camera_id)

    def generate():
        while True:
            jpeg = _manager.get_jpeg(camera_id)
            if jpeg is not None:
                yield (
                    b"--frame\r\n"
                    b"Content-Type: image/jpeg\r\n\r\n" + jpeg + b"\r\n"
                )
            time.sleep(0.033)

    return StreamingResponse(generate(), media_type="multipart/x-mixed-replace; boundary=frame")
