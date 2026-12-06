import django_filters

from apps.incidents.filters import CSVFilter
from .models import DispatchMessage


class DispatchMessageFilter(django_filters.FilterSet):
    # The tanod History page only shows messages whose incident has closed.
    # Matches against the status name so the API stays string-based, like the
    # incident list's status__in filter.
    incident_status__in = CSVFilter(field_name="incident__status__name")

    class Meta:
        model = DispatchMessage
        fields = ["incident"]
