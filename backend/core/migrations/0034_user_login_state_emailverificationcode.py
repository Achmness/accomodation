from django.db import migrations, models
import django.db.models.deletion
from django.db.models import Q


def activate_existing_users(apps, schema_editor):
    User = apps.get_model("core", "User")
    User.objects.filter(email_verified=True).update(can_login=True, status="active")
    User.objects.filter(email_verified=False).update(
        can_login=False, status="pending_verification"
    )


class Migration(migrations.Migration):
    dependencies = [("core", "0033_user_email_verified_provideroperation_emaildelivery_and_more")]

    operations = [
        migrations.AddField(
            model_name="user",
            name="can_login",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="user",
            name="status",
            field=models.CharField(
                choices=[
                    ("pending_verification", "Pending verification"),
                    ("pending_approval", "Pending approval"),
                    ("active", "Active"),
                    ("rejected", "Rejected"),
                ],
                default="pending_verification",
                max_length=24,
            ),
        ),
        migrations.AddConstraint(
            model_name="user",
            constraint=models.CheckConstraint(
                condition=Q(status__in=("pending_verification", "pending_approval", "active", "rejected")),
                name="user_registration_status_valid",
            ),
        ),
        migrations.AddIndex(
            model_name="user",
            index=models.Index(fields=["status", "can_login"], name="user_login_status_idx"),
        ),
        migrations.RunPython(activate_existing_users, migrations.RunPython.noop),
        migrations.CreateModel(
            name="EmailVerificationCode",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("code_hash", models.CharField(max_length=64)),
                ("expires_at", models.DateTimeField()),
                ("attempts", models.PositiveSmallIntegerField(default=0)),
                ("consumed_at", models.DateTimeField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("user", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="email_verification_codes", to="core.user")),
            ],
            options={
                "indexes": [
                    models.Index(fields=["user", "consumed_at", "expires_at"], name="email_code_active_idx"),
                    models.Index(fields=["expires_at"], name="email_code_expiry_idx"),
                ],
            },
        ),
    ]
