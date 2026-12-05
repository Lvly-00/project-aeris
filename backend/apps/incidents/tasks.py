import logging

from celery import shared_task
from django.db import close_old_connections

logger = logging.getLogger(__name__)


@shared_task(
    bind=True,
    name="incidents.send_dispatch_fanout",
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=60,
    retry_jitter=True,
    retry_kwargs={"max_retries": 5},
)
def send_dispatch_fanout(self, incident_id: int, actor_user_id: int | None = None) -> None:
    """Send dispatch message + tanod notifications for a dispatched incident."""
    close_old_connections()
    try:
        from apps.accounts.models import User
        from apps.dispatch.models import DispatchMessage
        from apps.incidents.models import Incident
        from apps.incidents.views import create_dispatch_message_and_notifications

        incident = Incident.objects.select_related("incident_type", "camera").get(pk=incident_id)
        actor = User.objects.filter(pk=actor_user_id).first() if actor_user_id else None

        # Avoid duplicate fan-out when a queued task is retried or replayed after
        # a worker comes back online.
        if DispatchMessage.objects.filter(incident=incident, recipient__isnull=True).exists():
            logger.info("Dispatch fan-out already exists; skipping (incident=%s)", incident_id)
            return

        create_dispatch_message_and_notifications(incident, actor)
    finally:
        close_old_connections()
