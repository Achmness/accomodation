from django.db import migrations, models


def forwards(apps, schema_editor):
    """Replace the old editable-details permissions with request management.

    Every existing assignment could previously review booking requests, so we
    grant ``manage_requests`` to preserve that access. ``confirm_cash_payments``
    is retained unchanged, and the obsolete ``edit_details`` / ``edit_location``
    rows are removed so staff no longer have property-editing permissions.
    """
    StaffAssignment = apps.get_model("core", "StaffAssignment")
    StaffPermission = apps.get_model("core", "StaffPermission")

    for assignment in StaffAssignment.objects.all():
        codes = set(
            StaffPermission.objects.filter(assignment=assignment).values_list(
                "code", flat=True
            )
        )
        if "manage_requests" not in codes:
            StaffPermission.objects.create(
                assignment=assignment, code="manage_requests"
            )
        StaffPermission.objects.filter(
            assignment=assignment, code__in=("edit_details", "edit_location")
        ).delete()


def backwards(apps, schema_editor):
    """Best-effort reverse mapping to the legacy permission codes."""
    StaffAssignment = apps.get_model("core", "StaffAssignment")
    StaffPermission = apps.get_model("core", "StaffPermission")

    for assignment in StaffAssignment.objects.all():
        codes = set(
            StaffPermission.objects.filter(assignment=assignment).values_list(
                "code", flat=True
            )
        )
        if "manage_requests" in codes:
            StaffPermission.objects.get_or_create(
                assignment=assignment, code="edit_details"
            )
        StaffPermission.objects.filter(
            assignment=assignment, code="manage_requests"
        ).delete()


class Migration(migrations.Migration):

    # PostgreSQL refuses to add the new check constraint in the same
    # transaction as the data rewrite ("pending trigger events"), so run the
    # schema and data steps outside a single atomic block.
    atomic = False

    dependencies = [
        ("core", "0035_ownerapplication_location_and_id_back"),
    ]

    operations = [
        migrations.RemoveConstraint(
            model_name="staffpermission",
            name="staff_permission_code_valid",
        ),
        migrations.AlterField(
            model_name="staffpermission",
            name="code",
            field=models.CharField(
                choices=[
                    ("manage_requests", "Manage booking requests"),
                    ("confirm_cash_payments", "Confirm cash payments"),
                ],
                max_length=24,
            ),
        ),
        migrations.RunPython(forwards, backwards),
        migrations.AddConstraint(
            model_name="staffpermission",
            constraint=models.CheckConstraint(
                condition=models.Q(
                    code__in=("manage_requests", "confirm_cash_payments")
                ),
                name="staff_permission_code_valid",
            ),
        ),
    ]
