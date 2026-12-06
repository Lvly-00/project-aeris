from django.db import models


class EmergencyContact(models.Model):
    """
    `incident_type` is optional; when NULL the contact is a general
    emergency contact.
    `category` groups contacts by agency (BFP, NDRRMC, PNP, or blank for general).
    """

    class Category(models.TextChoices):
        BFP = "BFP", "BFP"
        NDRRMC = "NDRRMC", "NDRRMC"
        PNP = "PNP", "PNP"

    name = models.CharField(max_length=200)
    phone_number = models.CharField(max_length=50)
    category = models.CharField(
        max_length=20,
        choices=Category.choices,
        blank=True,
        default="",
    )
    incident_type = models.ForeignKey(
        "lookups.IncidentType",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="emergency_contacts",
    )
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Emergency Contact"
        verbose_name_plural = "Emergency Contacts"
        ordering = ["incident_type__name", "name"]

    def __str__(self) -> str:
        return f"{self.name} ({self.phone_number})"
