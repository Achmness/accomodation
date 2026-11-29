from django.db import migrations, models
from django.db.models import Q


def preserve_legacy_online_records(apps, schema_editor):
    Payment = apps.get_model("core", "Payment")
    Payment.objects.filter(method="paymongo").update(method="legacy_online")


def restore_legacy_online_records(apps, schema_editor):
    Payment = apps.get_model("core", "Payment")
    Payment.objects.filter(method="legacy_online").update(method="paymongo")


class Migration(migrations.Migration):
    dependencies = [("core", "0016_move_in_payment_schema")]

    operations = [
        migrations.RemoveConstraint(model_name="payment", name="payment_method_valid"),
        migrations.RemoveConstraint(model_name="payment", name="payment_status_valid"),
        migrations.RenameField(model_name="payment", old_name="paymongo_checkout_id", new_name="legacy_online_checkout_id"),
        migrations.RenameField(model_name="payment", old_name="paymongo_payment_id", new_name="legacy_online_payment_id"),
        migrations.AddField(
            model_name="payment",
            name="maya_payment_id",
            field=models.CharField(blank=True, max_length=100, null=True, unique=True),
        ),
        migrations.AlterField(
            model_name="payment",
            name="method",
            field=models.CharField(choices=[("cash", "Cash"), ("maya", "Maya"), ("legacy_online", "Legacy Online")], max_length=20),
        ),
        migrations.AlterField(
            model_name="payment",
            name="status",
            field=models.CharField(choices=[("pending", "Pending"), ("paid", "Paid"), ("failed", "Failed"), ("expired", "Expired"), ("cancelled", "Cancelled"), ("refunded", "Refunded")], default="pending", max_length=10),
        ),
        migrations.RunPython(preserve_legacy_online_records, restore_legacy_online_records),
        migrations.AddConstraint(
            model_name="payment",
            constraint=models.CheckConstraint(condition=Q(method__in=("cash", "maya", "legacy_online")), name="payment_method_valid"),
        ),
        migrations.AddConstraint(
            model_name="payment",
            constraint=models.CheckConstraint(condition=Q(status__in=("pending", "paid", "failed", "expired", "cancelled", "refunded")), name="payment_status_valid"),
        ),
    ]
