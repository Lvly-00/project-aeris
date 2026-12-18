import logging
from django_filters import rest_framework as filters
from rest_framework import status, viewsets, permissions
from rest_framework.decorators import action
from rest_framework.response import Response
from .models import AuditLog
from .serializers import AuditLogSerializer
from .services import write_audit

logger = logging.getLogger(__name__)

_AI_CONFIG_FIELD_LABELS = {
    "confidence_threshold": "Detection Confidence Threshold",
    "type_thresholds.Fire": "Fire threshold",
    "type_thresholds.Smoke": "Smoke threshold",
    "type_thresholds.Vehicle_Accident": "Vehicle Accident threshold",
}


def _as_percent(value) -> int | None:
    try:
        return round(float(value) * 100)
    except (TypeError, ValueError):
        return None


def _format_ai_config_change(change: dict):
    """Return (description, details) for a validated AI config change."""
    field = change.get("field")
    previous = change.get("from")
    new = change.get("to")

    if field == "restored_defaults":
        message = "AI settings restored to their default values."
        details = {"field": field, "message": message, "restored_defaults": True}
        return message, details

    if field == "detection_enabled":
        message = f"AI detection {'enabled' if bool(new) else 'disabled'}."
        details = {
            "field": field,
            "message": message,
            "previous_value": previous,
            "new_value": new,
        }
        return message, details

    label = _AI_CONFIG_FIELD_LABELS.get(field)
    new_percent = _as_percent(new)
    if not label or new_percent is None:
        return None

    previous_percent = _as_percent(previous)
    message = (
        f"{label} changed to {new_percent}%."
        if previous_percent is None
        else f"{label} changed from {previous_percent}% to {new_percent}%."
    )
    details = {
        "field": field,
        "message": message,
        "previous_value": previous_percent,
        "new_value": new_percent,
    }
    return message, details


class AuditLogFilter(filters.FilterSet):
    action = filters.CharFilter(field_name="action", lookup_expr="iexact")
    start_date = filters.DateTimeFilter(field_name="created_at", lookup_expr="gte")
    end_date = filters.DateTimeFilter(field_name="created_at", lookup_expr="lte")

    class Meta:
        model = AuditLog
        fields = ["action", "user", "resource_type", "start_date", "end_date"]


class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = AuditLogSerializer
    permission_classes = [permissions.IsAuthenticated]
    filterset_class = AuditLogFilter
    search_fields = [
        "user__first_name",
        "user__last_name",
        "user__email",
        "ip_address",
        "user_agent",
        "action",
    ]

    def get_queryset(self):
        qs = AuditLog.objects.select_related("user", "user__role").all()
        user = self.request.user
        if user.role.name != "CCTV Chief":
            qs = qs.filter(user=user)
        return qs

    @action(detail=False, methods=["get"], url_path="actions")
    def actions(self, request) -> Response:
        values = (
            AuditLog.objects.filter(user=self.request.user)
            if self.request.user.role.name != "CCTV Chief"
            else AuditLog.objects
        )
        return Response(list(values.values_list("action", flat=True).distinct().order_by("action")))

    @action(detail=False, methods=["get"], url_path="recent")
    def recent(self, request) -> Response:
        qs = self.get_queryset()[:50]
        serializer = self.get_serializer(qs, many=True)
        return Response(serializer.data)

    @action(detail=False, methods=["post"], url_path="ai-config")
    def log_ai_config(self, request) -> Response:
        """Record AI configuration changes made through the desktop settings UI."""
        if not getattr(request.user, "is_admin", lambda: False)():
            return Response(
                {"detail": "Only CCTV Chief users can log AI configuration changes."},
                status=status.HTTP_403_FORBIDDEN,
            )

        changes = request.data.get("changes")
        if not isinstance(changes, list) or not changes:
            return Response(
                {"detail": "No AI configuration changes were supplied."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(changes) > 20:
            return Response(
                {"detail": "Too many AI configuration changes were supplied."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        logged = 0
        for change in changes:
            if not isinstance(change, dict):
                continue
            formatted = _format_ai_config_change(change)
            if not formatted:
                continue
            _message, details = formatted
            write_audit(
                request,
                AuditLog.Action.AI_CONFIG_CHANGED,
                user=request.user,
                resource_type="AI_Config",
                resource_id=None,
                details=details,
            )
            logged += 1

        return Response({"logged": logged}, status=status.HTTP_201_CREATED)