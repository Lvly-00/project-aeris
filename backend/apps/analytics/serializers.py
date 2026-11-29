from rest_framework import serializers

from config.field_limits import TEXT_MAX_LENGTH


class AnalyticsQuerySerializer(serializers.Serializer):
    date_from = serializers.DateTimeField(required=False)
    date_to = serializers.DateTimeField(required=False)
    incident_type = serializers.CharField(
        required=False, max_length=TEXT_MAX_LENGTH
    )
