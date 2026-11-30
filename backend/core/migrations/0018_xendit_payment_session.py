from django.db import migrations, models
from django.db.models import Q


class Migration(migrations.Migration):
    dependencies = [("core", "0017_replace_paymongo_with_maya")]

    operations = [
        migrations.RemoveConstraint(model_name="payment", name="payment_method_valid"),
        migrations.AddField(
            model_name="payment",
            name="xendit_session_id",
            field=models.CharField(blank=True, max_length=100, null=True, unique=True),
        ),
        migrations.AddField(
            model_name="payment",
            name="xendit_payment_id",
            field=models.CharField(blank=True, max_length=100, null=True, unique=True),
        ),
        migrations.AlterField(
            model_name="payment",
            name="method",
            field=models.CharField(
                choices=[
                    ("cash", "Cash"),
                    ("maya", "Maya"),
                    ("xendit", "Xendit"),
                    ("legacy_online", "Legacy Online"),
                ],
                max_length=20,
            ),
        ),
        migrations.AddConstraint(
            model_name="payment",
            constraint=models.CheckConstraint(
                condition=Q(method__in=("cash", "maya", "xendit", "legacy_online")),
                name="payment_method_valid",
            ),
        ),
    ]
