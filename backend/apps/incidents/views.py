import json
import logging
import threading
from django.conf import settings
from django.db import transaction
from django.db.models import Count, F, Min, Q
from django.db.models.functions import Coalesce
from django.utils import timezone
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.permissions import SAFE_METHODS, IsAuthenticated

from apps.accounts.models import User
from apps.accounts.permissions import CanVerifyIncident
from apps.audit.models import AuditLog
from apps.audit.services import write_audit
from apps.cameras.models import Camera
from apps.dispatch.models import DispatchMessage, IncidentTimeline
from apps.lookups.models import IncidentStatus, IncidentType, NotificationType
from apps.notifications.models import Notification
from apps.notifications.serializers import NotificationSerializer
from .filters import IncidentFilter
from .models import Incident
from .serializers import (
    IncidentSerializer,
    IncidentCreateSerializer,
    IncidentListSerializer,
    IncidentStatusUpdateSerializer,
)

logger = logging.getLogger(__name__)

# A camera is considered "clear" once its incident reaches one of these states.
# An AI detection arriving after that re-arms the camera and alerts again.
CLOSED_INCIDENT_STATUSES = ["Resolved", "Dismissed"]

# Shown in place of a camera name when the camera was deleted out from under
# an incident, which leaves the incident with no camera of its own.
UNASSIGNED_CAMERA_LABEL = "Unassigned"

# How many individual detection hits we retain per incident. A camera keeps
# re-detecting while an incident is live; this bounds both the row count and
# the snapshot storage while keeping `detection_count` as the true total.
MAX_DETECTIONS_PER_INCIDENT = 50


def record_detection_hit(incident, type_obj, camera, confidence, evidence, bbox_raw):
    """
    Persist one AI detection hit against the incident so operators can review
    each re-detection individually and mark it real or a false positive.

    Returns the created Detection, or None when the incident has hit its
    retention cap. Detections without a camera are skipped — Detection.camera
    is required and there is nothing to group them under.
    """
    from apps.detections.models import Detection

    if camera is None:
        return None

    if incident.detections.count() >= MAX_DETECTIONS_PER_INCIDENT:
        return None

    bbox = []
    if bbox_raw:
        try:
            parsed = json.loads(bbox_raw) if isinstance(bbox_raw, str) else bbox_raw
            if isinstance(parsed, (list, tuple)):
                bbox = [parsed[0], parsed[1], parsed[2], parsed[3]]
            elif isinstance(parsed, dict) and {"x1", "y1", "x2", "y2"} <= parsed.keys():
                bbox = [parsed["x1"], parsed["y1"], parsed["x2"], parsed["y2"]]
        except (ValueError, TypeError, IndexError, KeyError):
            logger.debug("Ignoring unparseable bbox: %r", bbox_raw)

    return Detection.objects.create(
        incident=incident,
        camera=camera,
        incident_type=type_obj,
        confidence_score=confidence,
        bbox_coords=bbox,
        frame_timestamp=timezone.now(),
        snapshot_image=evidence,
    )


def find_open_incident(camera, lock=False, incident_type=None):
    """
    Return the still-open *live* incident for a camera, or None.

    Used to group repeat AI detections: while a live incident is open the
    camera keeps folding new detections into it instead of raising a new
    alert. Simulations are deliberately excluded — they are test alerts, so
    they must not occupy a camera's live slot and mask real detections.

    One incident is kept open per camera at a time, regardless of detection
    type. If Fire and Smoke both trigger on the same camera, the second
    detection is folded into the already-open Fire incident rather than
    creating a separate Smoke incident. The incident_type filter is kept as
    a parameter for callers that need type-scoped lookups (e.g. tests), but
    the production create_from_detection path does not pass it so that all
    types share the same camera slot.
    """
    if camera is None:
        return None

    queryset = Incident.objects.filter(
        camera=camera,
        source=Incident.Source.AI,
    )
    if incident_type is not None:
        queryset = queryset.filter(incident_type=incident_type)

    queryset = queryset.exclude(
        status__name__in=CLOSED_INCIDENT_STATUSES
    )
    if lock:
        queryset = queryset.select_for_update()
    return queryset.order_by("-detected_at").first()


def broadcast_incident(event_type, incident_data):
    """
    event_type: 'incident_created' or 'incident_update'
    """
    try:
        channel_layer = get_channel_layer()
        async_to_sync(channel_layer.group_send)(
            "incidents",
            {
                "type": event_type,
                "payload": incident_data,
            },
        )
    except Exception as e:
        logger.error(f"WebSocket Broadcast Failed: {e}")


def broadcast_stats_changed():
    """
    Tell every connected client that a dashboard figure may have moved.

    Incident creates and updates already carry their own payload, but other
    writes the dashboard counts have nothing meaningful to send — a camera
    being added, a user being deleted, an incident being removed. Those left
    the tiles stale until the next poll, so clients refetch on this hint
    instead. Deliberately payload-free: the dashboard re-reads the numbers
    rather than trusting a count computed before the write finished.
    """
    try:
        channel_layer = get_channel_layer()
        async_to_sync(channel_layer.group_send)(
            "incidents",
            {"type": "stats_changed"},
        )
    except Exception as e:
        logger.error(f"WebSocket Stats Broadcast Failed: {e}")


def broadcast_camera_changed(camera, action: str):
    """
    Tell clients a camera row was created, edited or removed.

    The Incidents page labels each row with its camera's name and location, so
    renaming a camera has to reach those cards as well as the camera list.
    Carrying the id lets a client drop the matching row instantly; clients that
    just refetch are still correct without it.
    """
    try:
        channel_layer = get_channel_layer()
        async_to_sync(channel_layer.group_send)(
            "incidents",
            {
                "type": "camera_changed",
                "payload": {
                    "action": action,
                    "camera_id": camera.id,
                    "name": camera.name,
                    "location_name": camera.location_name,
                },
            },
        )
    except Exception as e:
        logger.error(f"WebSocket Camera Broadcast Failed: {e}")


def broadcast_notification(notification):
    """
    Push a notification to the user it is addressed to. Every notification
    has a recipient, so it is sent to that user's private group
    (user_{id}) — admins and tanods never receive each other's toasts.

    Also delivers a Web Push (background) notification to every device the
    recipient has subscribed from, so the alert reaches them even when the
    app is not open in the browser.
    """
    try:
        recipient = getattr(notification, "recipient", None)
        if recipient is not None and not getattr(recipient, "receive_notifications", True):
            return
        channel_layer = get_channel_layer()
        recipient_id = getattr(notification, "recipient_id", None)
        group = f"user_{recipient_id}" if recipient_id else "incidents"

        serialized = NotificationSerializer(notification).data
        async_to_sync(channel_layer.group_send)(
            group,
            {
                "type": "user_notification_new",
                "payload": serialized,
            },
        )

        # Background (Web Push) — fires even when the tab is closed.
        # Run in a daemon thread so the HTTP response is not held up by
        # the push HTTP round-trip (each call can take several seconds).
        if recipient is not None:
            incident_id = getattr(notification, "incident_id", None)
            # Build a deep-link URL appropriate for the recipient's role.
            # Admins/operators land on the incident detail page;
            # tanods land on their dispatch messages list for that incident.
            role_name = getattr(getattr(recipient, "role", None), "name", "")
            if role_name in ("CCTV Chief", "CCTV Operator"):
                url = f"/pwa/admin/incidents/{incident_id}" if incident_id else "/pwa"
            else:
                url = f"/pwa/tanod/messages?incident={incident_id}" if incident_id else "/pwa/tanod/messages"

            push_payload = {
                "title": notification.title,
                "message": notification.message or "",
                "priority": notification.priority,
                "incident_id": incident_id,
                "notification_id": notification.pk,
                "url": url,
            }

            def _send_push(r=recipient, p=push_payload):
                try:
                    from apps.notifications.views import push_to_user
                    push_to_user(r, p)
                except Exception as push_err:
                    logger.warning("[PUSH] push_to_user error: %s", push_err)

            t = threading.Thread(target=_send_push, daemon=True)
            t.start()
    except Exception as e:
        logger.error(f"WebSocket Notification Broadcast Failed: {e}")

def create_incident_notification(incident):
    """
    Create an Alert notification for a detected incident and push it
    in real-time to all connected clients. Notifications are sent per
    admin/operator user (role-specific) so tanods only receive dispatch
    notifications — not the admin's incident alerts.
    """
    priority = (
        "High" if incident.confidence_score >= 0.8 else "Medium"
    )
    try:
        alert_type = NotificationType.objects.get(name="Alert")
    except NotificationType.DoesNotExist:
        logger.warning("NotificationType 'Alert' not found — skipping incident notification")
        return None
    type_name = incident.incident_type.name

    # Skip users who have opted out of notifications (receive_notifications=False).
    for recipient in User.objects.filter(
        role__name__in=["CCTV Chief", "CCTV Operator"],
        receive_notifications=True,
    ):
        notification = Notification.objects.create(
            incident=incident,
            recipient=recipient,
            title=f"{type_name} Detected",
            message=(
                incident.description
                or f"{type_name} detected"
            ),
            notification_type=alert_type,
            priority=priority,
        )

        broadcast_notification(notification)

    return None


def incident_location(incident):
    """Human readable place for an incident: the camera's location, else its name.

    Location is optional on a camera, so an unlabelled one is identified by its
    name rather than telling responders the incident happened nowhere.
    """
    camera = incident.camera
    if camera is None:
        return "Unknown location"
    return camera.location_name or camera.name


def incident_label(incident):
    return incident.incident_type.name.replace("_", " ")


def create_dispatch_message_and_notifications(incident, user):
    """
    Called when an incident is dispatched:
    - broadcasts a DispatchMessage to all tanods (realtime message inbox)
    - creates dispatch notifications for tanods only (admins keep the
      "Detected" alerts; dispatch notifications are tanod-only)
    """
    location = incident_location(incident)
    incident_no = f"INC-2026-{str(incident.id).zfill(6)}"
    label = incident_label(incident)
    priority = (
        Notification.Priority.HIGH
        if incident.severity in ("High", "Critical")
        else Notification.Priority.MEDIUM
    )
    info_type = NotificationType.objects.get(name="Info")

    # 1) Dispatch message broadcast to all tanods
    message = DispatchMessage.objects.create(
        incident=incident,
        title=f"{label.title()} Dispatch",
        body=(
            f"A {label} incident has been reported at {location} "
            f"(Incident No. {incident_no}). All available Barangay Tanods "
            "are ordered to proceed immediately to the barangay hall for "
            "briefing and to respond to the incident."
        ),
        dispatched_by=user,
        recipient=None,
    )
    from apps.dispatch.views import broadcast_message
    broadcast_message(message)

    # 2) Dispatch notifications — tanod users only (opt-out users skipped)
    tanod_users = User.objects.filter(
        role__name="Barangay Tanod",
        receive_notifications=True,
    )
    for tanod in tanod_users:
        tanod_notification = Notification.objects.create(
            incident=incident,
            recipient=tanod,
            title=f"New Dispatch: {label.title()}",
            message=(
                f"You have been dispatched to a {label} incident at {location}. "
                "Proceed to the barangay hall for briefing and respond immediately."
            ),
            notification_type=info_type,
            priority=priority,
        )
        broadcast_notification(tanod_notification)


class IncidentViewSet(viewsets.ModelViewSet):
    queryset = Incident.objects.select_related(
        "camera", "incident_type", "status",
        "recorded_by", "verified_by", "dismissed_by",
    ).all()
    permission_classes = [IsAuthenticated]
    search_fields = ["incident_type__name", "description", "status__name"]
    filterset_class = IncidentFilter
    ordering_fields = [
        "detected_at",
        "created_at",
        "resolved_at",
        "dismissed_at",
        "archived_at",
        "severity",
        # Synthetic field used by the History page: the moment an incident
        # actually entered history, whichever way it was closed.
        "closed_at",
    ]

    def get_queryset(self):
        queryset = super().get_queryset()
        if "closed_at" in self.request.query_params.get("ordering", ""):
            queryset = queryset.annotate(
                closed_at=Coalesce("resolved_at", "dismissed_at", "created_at")
            )
        return queryset

    def get_permissions(self):
        """
        Every signed-in role may read incidents (tanods need their dispatch
        context), but dispatching, verifying, dismissing and deleting are
        operator actions. Without this split a tanod token could drive the
        whole incident state machine.
        """
        if self.request.method in SAFE_METHODS:
            return [IsAuthenticated()]
        return [CanVerifyIncident()]

    def get_serializer_class(self):
        if self.action == "create":
            return IncidentCreateSerializer
        if self.action == "list":
            return IncidentListSerializer
        return IncidentSerializer

    def perform_destroy(self, instance):
        incident_id = instance.pk
        instance.delete()
        write_audit(
            self.request,
            AuditLog.Action.INCIDENT_ARCHIVED,
            user=self.request.user,
            resource_type="Incident",
            resource_id=incident_id,
            details={"reason": "deleted"},
        )
        # Every incident write moves the dashboard's incident tallies.
        broadcast_stats_changed()

    def perform_create(self, serializer):
        incident = serializer.save()

        IncidentTimeline.objects.create(
            incident=incident,
            event_type=IncidentTimeline.EventType.DETECTED,
            title=f"{incident.incident_type.name} detected",
            actor=self.request.user,
        )

        write_audit(
            self.request,
            AuditLog.Action.INCIDENT_DETECTED,
            user=self.request.user,
            resource_type="Incident",
            resource_id=incident.pk,
            details={
                "incident_type": incident.incident_type.name,
                "severity": incident.severity,
                "camera": incident.camera.name if incident.camera else None,
                "source": incident.source,
            },
        )

        data = IncidentSerializer(
            incident,
            context={"request": self.request},
        ).data

        broadcast_incident(
            "incident_created",
            data,
        )

        create_incident_notification(incident)

    @action(
    detail=False,
    methods=["post"],
    url_path="create-from-detection"
)
    def create_from_detection(self, request) -> Response:
        incident_type = request.data.get("incident_type")
        camera_id = request.data.get("camera_id")
        confidence_score = request.data.get("confidence_score")
        # Callers that omit `source` are treated as simulations, which always
        # create a fresh incident + alert. Only live AI detections are grouped.
        source = request.data.get("source") or Incident.Source.SIMULATION

        if not incident_type:
            return Response(
                {
                    "error": "incident_type is required"
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            type_obj = IncidentType.objects.get(name=incident_type)
        except IncidentType.DoesNotExist:
            return Response(
                {"error": f"Unknown incident_type '{incident_type}'"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            confidence = float(confidence_score or 0)
        except (TypeError, ValueError):
            return Response(
                {
                    "error": "confidence_score must be a number"
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        camera = None
        if camera_id:
            try:
                camera = Camera.objects.get(id=camera_id)
            except Camera.DoesNotExist:
                return Response(
                    {"error": "Camera not found"},
                    status=status.HTTP_404_NOT_FOUND,
                )

        group_repeats = source == Incident.Source.AI
        is_test_alert = source == Incident.Source.SIMULATION
        evidence = request.FILES.get("evidence") or None
        bbox_raw = request.data.get("bbox")

        # Fallback: if the caller didn't attach a frame snapshot, pull the
        # latest JPEG from the AI service so the incident always has evidence.
        if evidence is None and camera_id and source == Incident.Source.AI:
            try:
                import os, io
                import requests as _req
                from django.core.files.uploadedfile import InMemoryUploadedFile
                from config.views.ai_proxy import AI_SERVICE_URL as _ai_url
                _ai_key = os.environ.get("AI_SERVICE_API_KEY", "") or getattr(settings, "INTERNAL_API_KEY", "")
                _resp = _req.get(f"{_ai_url}/cameras/{camera_id}/frame",
                    headers={"X-API-Key": _ai_key}, timeout=3)
                if _resp.status_code == 200 and _resp.content:
                    _buf = io.BytesIO(_resp.content)
                    evidence = InMemoryUploadedFile(
                        _buf, "evidence_image", f"snapshot_{camera_id}.jpg",
                        "image/jpeg", len(_resp.content), None)
            except Exception:
                pass

        # A simulation can fire a small burst so the review list has something
        # to triage. Live AI cadence is driven by the detector, not by this.
        repeat = 1
        if is_test_alert:
            try:
                repeat = max(1, min(int(request.data.get("repeat") or 1), 10))
            except (TypeError, ValueError):
                repeat = 1

        with transaction.atomic():
            open_incident = (
                find_open_incident(camera, lock=True)
                if group_repeats
                else None
            )

            if open_incident is not None:
                # Same camera, same ongoing incident — fold this detection into
                # it and stay silent so operators get exactly one alert. The hit
                # is still recorded so the detail screen can list them all.
                updates = {"detection_count": F("detection_count") + 1}
                if confidence > open_incident.confidence_score:
                    updates["confidence_score"] = confidence

                Incident.objects.filter(pk=open_incident.pk).update(**updates)
                open_incident.refresh_from_db(fields=list(updates))

                # Backfill evidence_image if the incident was created without one.
                if evidence and not open_incident.evidence_image:
                    open_incident.evidence_image = evidence
                    open_incident.save(update_fields=["evidence_image"])

                record_detection_hit(
                    open_incident, type_obj, camera, confidence,
                    evidence, bbox_raw,
                )

                logger.info(
                    "[Incidents] Grouped repeat detection into incident "
                    "%s (camera=%s, count=%s)",
                    open_incident.pk,
                    camera.name if camera else None,
                    open_incident.detection_count,
                )

                data = IncidentSerializer(
                    open_incident,
                    context={"request": request},
                ).data

                # Broadcast the update so connected clients see the rising
                # detection count and confidence in real time instead of
                # waiting for the next poll cycle.
                broadcast_incident("incident_update", data)

                return Response(
                    {**data, "grouped": True},
                    status=status.HTTP_200_OK,
                )

            incident = Incident.objects.create(
                incident_type=type_obj,
                severity="Medium" if confidence < 0.8 else "High",
                status=IncidentStatus.objects.get(name="Detected"),
                camera=camera,
                confidence_score=confidence,
                description=f"AI detected {type_obj.name} from {camera.name if camera else 'simulation'}",
                recorded_by=request.user,
                source=source,
                evidence_image=evidence,
            )

            # The Incident save above reads the file to upload it to Cloudinary.
            # Seek back to 0 so record_detection_hit can upload the same bytes
            # again for the Detection row without getting an empty stream.
            if evidence is not None and hasattr(evidence, 'seek'):
                try:
                    evidence.seek(0)
                except Exception:
                    evidence = None

            recorded = 0
            for index in range(repeat):
                row = record_detection_hit(
                    incident, type_obj, camera, confidence,
                    # Only the first row carries the snapshot; repeating the same
                    # image per hit would just multiply the storage.
                    evidence if index == 0 else None,
                    bbox_raw,
                )
                if row is not None:
                    recorded += 1

            # The counter must match the rows actually kept, otherwise the card
            # reports a single hit for a multi-hit burst.
            if recorded != incident.detection_count:
                incident.detection_count = recorded
                incident.save(update_fields=["detection_count"])

        data = IncidentSerializer(
            incident,
            context={"request": request}
        ).data

        write_audit(
            request,
            AuditLog.Action.INCIDENT_DETECTED,
            user=request.user,
            resource_type="Incident",
            resource_id=incident.pk,
            details={
                "incident_type": incident.incident_type.name,
                "severity": incident.severity,
                "camera": incident.camera.name if incident.camera else None,
                "source": incident.source,
            },
        )

        broadcast_incident(
            "incident_created",
            data
        )

        try:
            create_incident_notification(incident)
        except Exception as e:
            logger.error(f"create_incident_notification failed (incident {incident.pk}): {e}")

        return Response(
            {**data, "grouped": False},
            status=status.HTTP_201_CREATED
        )

    @action(detail=True, methods=["patch"], url_path="status")
    def status_transition(self, request, pk=None) -> Response:
        incident = self.get_object()
        serializer = IncidentStatusUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        new_status = serializer.validated_data["status"]
        notes = serializer.validated_data.get("notes", "")
        dismiss_reason = serializer.validated_data.get("dismiss_reason", "")
        dismiss_notes = (serializer.validated_data.get("dismiss_notes", "") or "").strip()
        user = request.user
        now = timezone.now()

        current_status = incident.status.name

        # ENFORCED SIMPLIFIED STATE MACHINE
        allowed_transitions = {
            "Detected": ["Verified", "Dismissed"],
            "Verified": ["Dispatched", "Dismissed"],
            "Dispatched": ["Resolved"],
            "Resolved": [],
            "Dismissed": ["Detected"],
        }

        if new_status not in allowed_transitions.get(current_status, []):
            return Response(
                {"error": f"Cannot transition from {current_status} to {new_status}"},
                status=400
            )

        # Update fields
        incident.status = IncidentStatus.objects.get(name=new_status)
        if new_status == "Verified":
            incident.verified_at = now
            incident.verified_by = user
        elif new_status == "Dispatched":
            incident.dispatched_at = now
        elif new_status == "Resolved":
            incident.resolved_at = now
            if incident.detected_at:
                incident.duration = str(now - incident.detected_at)
        elif new_status == "Dismissed":
            incident.dismissed_at = now
            incident.dismissed_by = user
            incident.dismiss_reason = dismiss_reason
            incident.dismiss_notes = dismiss_notes
        elif new_status == "Detected":
            # Reopening undoes the dismissal, so a stored reason no longer
            # describes an incident that is back in the active list.
            incident.dismissed_at = None
            incident.dismissed_by = None
            incident.dismiss_reason = ""
            incident.dismiss_notes = ""

        incident.save()

        transition_action = {
            "Verified": AuditLog.Action.INCIDENT_VERIFIED,
            "Dismissed": AuditLog.Action.INCIDENT_DISMISSED,
            "Dispatched": AuditLog.Action.INCIDENT_DISPATCHED,
            "Resolved": AuditLog.Action.INCIDENT_RESOLVED,
        }.get(new_status)
        if transition_action is not None:
            audit_details = {
                "from_status": current_status,
                "notes": notes or None,
            }
            if new_status == "Dismissed":
                # The reason is the point of the prompt: keep it in the audit
                # trail alongside the incident row itself.
                audit_details["dismiss_reason"] = dismiss_reason
                audit_details["dismiss_notes"] = dismiss_notes or None
            write_audit(
                request,
                transition_action,
                user=user,
                resource_type="Incident",
                resource_id=incident.pk,
                details=audit_details,
            )

        # Notes are recorded as timeline entries (review_notes was removed).
        if notes:
            IncidentTimeline.objects.create(
                incident=incident,
                event_type=IncidentTimeline.EventType.NOTE_ADDED,
                title="Note added",
                description=notes,
                actor=user,
            )

        # Automatically send a dispatch message + role-specific notifications
        # to the tanods when the incident is dispatched by the admin.
        # Enqueue via Celery so the status API returns immediately; the worker
        # handles fan-out with retries. Fall back to synchronous execution when
        # Celery/Redis is not configured (e.g. local desktop mode).
        if new_status == "Dispatched":
            enqueued = False
            redis_url = ""
            try:
                from decouple import config as decouple_config
                redis_url = decouple_config("REDIS_URL", default="")
            except Exception:
                redis_url = ""

            if redis_url:
                try:
                    from apps.incidents.tasks import send_dispatch_fanout
                    send_dispatch_fanout.delay(incident.pk, user.pk)
                    enqueued = True
                except Exception:
                    logger.exception(
                        "Failed to enqueue dispatch fan-out; running synchronously (incident=%s)",
                        incident.pk,
                    )
            if not enqueued:
                create_dispatch_message_and_notifications(incident, user)

        # Timeline entry for the transition itself
        IncidentTimeline.objects.create(
            incident=incident,
            event_type=new_status,
            title=f"Incident marked as {new_status.lower()}",
            actor=user,
        )

        # Broadcast Update to Phone App
        result = IncidentSerializer(
            incident,
            context={"request": request},
        ).data

        broadcast_incident(
            "incident_update",
            result,
        )

        return Response(result)

    @action(detail=False, methods=["get", "delete"], url_path="by-camera")
    def by_camera(self, request) -> Response:
        if request.method == "DELETE":
            return self.delete_open_by_camera(request)

        """
        One row per camera that has an open incident.

        Operators think in cameras, not in individual detections, so the
        incidents list is grouped: a camera appears once, pointing at its most
        recent open incident, with the review progress for its detections.
        """
        from apps.detections.models import Detection

        open_incidents = (
            Incident.objects.select_related("camera", "incident_type", "status")
            .exclude(status__name__in=CLOSED_INCIDENT_STATUSES)
            .order_by("-detected_at")
        )

        # Newest open incident per camera. Done in Python rather than with
        # .distinct("camera_id") so it also works on SQLite.
        newest_by_camera: dict = {}
        unassigned: list = []
        for incident in open_incidents:
            # Deleting a camera nulls out its incidents, so those rows would
            # otherwise sit in the database counted on the dashboard while
            # being unreachable here. Surface them as one placeholder row.
            if incident.camera_id is None:
                unassigned.append(incident)
            else:
                newest_by_camera.setdefault(incident.camera_id, incident)

        groups = list(newest_by_camera.items())
        if unassigned:
            groups.append((None, unassigned[0]))

        rows = []
        for camera_id, incident in groups:
            detections = Detection.objects.filter(incident=incident)

            verdicts = {
                row["verdict"]: row["n"]
                for row in detections.values("verdict").annotate(n=Count("id"))
            }

            # A camera can detect more than one kind of thing during a single
            # incident (a fire and its smoke, say). Surface every distinct type
            # so the camera row isn't reduced to whatever fired first.
            incident_types = [incident.incident_type.name]
            for row in (
                detections.values("incident_type__name")
                .annotate(n=Count("id"), first_seen=Min("id"))
                .order_by("-n", "first_seen")
            ):
                name = row["incident_type__name"]
                if name not in incident_types:
                    incident_types.append(name)

            rows.append(
                {
                    "camera": camera_id,
                    "camera_name": (
                        incident.camera.name
                        if incident.camera_id is not None
                        else UNASSIGNED_CAMERA_LABEL
                    ),
                    "location_name": (
                        incident.camera.location_name
                        if incident.camera_id is not None
                        else None
                    ),
                    "incident": IncidentSerializer(
                        incident,
                        context={"request": request},
                    ).data,
                    "detection_count": incident.detection_count,
                    "incident_types": incident_types,
                    "verdict_counts": {
                        "pending": verdicts.get("pending", 0),
                        "true": verdicts.get("true", 0),
                        "false": verdicts.get("false", 0),
                    },
                }
            )

        return Response(rows)

    def delete_open_by_camera(self, request) -> Response:
        """
        Clear every open incident on the given cameras.

        The list shows one row per camera, but a camera can hold several open
        incidents at once — repeated simulations each open their own, for
        example. Deleting only the row's newest incident left the older ones
        behind, so the operator had to repeat "delete all" until every batch
        was gone. Deleting a camera row now means clearing that camera.
        """
        raw = request.data.get("camera_ids") or []
        if not isinstance(raw, list):
            return Response(
                {"error": "camera_ids must be a list"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # `null` stands for the placeholder row, i.e. every open incident
        # whose camera has since been deleted.
        camera_ids: list[int] = []
        include_unassigned = False
        for value in raw:
            if value is None:
                include_unassigned = True
                continue
            try:
                camera_ids.append(int(value))
            except (TypeError, ValueError):
                return Response(
                    {"error": "camera_ids must contain integers or null"},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if not camera_ids and not include_unassigned:
            return Response({"deleted": 0})

        doomed = Incident.objects.filter(
            Q(camera_id__in=camera_ids) | Q(camera__isnull=True)
        ).exclude(
            status__name__in=CLOSED_INCIDENT_STATUSES
        )

        deleted = doomed.count()
        doomed.delete()
        write_audit(
            request,
            AuditLog.Action.INCIDENT_ARCHIVED,
            user=request.user,
            resource_type="Incident",
            details={
                "camera_ids": camera_ids,
                "include_unassigned": include_unassigned,
                "deleted": deleted,
            },
        )
        broadcast_stats_changed()

        return Response({"deleted": deleted})

    @action(detail=False, methods=["get"], url_path="dashboard-stats")
    def dashboard_stats(self, request) -> Response:
        """
        Real numbers for the dashboard. Every count is derived from the live
        tables so the page never has to fall back on placeholder figures.
        """
        from apps.accounts.models import User
        from apps.detections.models import Detection

        base = Incident.objects.all()
        open_incidents = base.exclude(status__name__in=CLOSED_INCIDENT_STATUSES)

        # Soft-deleted accounts (is_active=False) are hidden everywhere else,
        # so they must not inflate the user totals either.
        active_users = User.objects.filter(is_active=True)

        def tally(queryset, field) -> list:
            return [
                {"name": row[field], "count": row["n"]}
                for row in queryset
            ]

        # `Detection.incident` is SET_NULL, so a deleted incident leaves its
        # detections behind. Counting those would make the verdict ring grow
        # past the incidents an operator can actually see.
        reviewed = Detection.objects.filter(incident__isnull=False)
        verdicts = {
            choice: reviewed.filter(verdict=choice).count()
            for choice in Detection.Verdict.values
        }

        return Response({
            "total_users": active_users.count(),
            "total_cameras": Camera.objects.count(),
            "total_tanods": active_users.filter(
                role__name="Barangay Tanod"
            ).count(),
            "total_incidents": base.count(),
            "active_incidents": open_incidents.count(),
            "today_incidents": base.filter(
                detected_at__date=timezone.now().date()
            ).count(),
            "by_status": tally(
                base.values("status__name")
                .annotate(n=Count("id"))
                .order_by("-n"),
                "status__name",
            ),
            "by_type": tally(
                base.values("incident_type__name")
                .annotate(n=Count("id"))
                .order_by("-n"),
                "incident_type__name",
            ),
            "verdicts": {
                "pending": verdicts.get(Detection.Verdict.PENDING, 0),
                "true": verdicts.get(Detection.Verdict.TRUE, 0),
                "false": verdicts.get(Detection.Verdict.FALSE, 0),
            },
        })

    @action(detail=True, methods=["get"], url_path="timeline")
    def timeline(self, request, pk=None) -> Response:
        from apps.dispatch.serializers import IncidentTimelineSerializer
        qs = IncidentTimeline.objects.select_related("actor").filter(incident_id=pk).order_by("created_at")
        serializer = IncidentTimelineSerializer(qs, many=True)
        return Response(serializer.data)
