from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0028_verification_owner_application_and_property_governance"),
    ]

    operations = [
        migrations.AddField(
            model_name="identityverification",
            name="document_back",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="identityverification",
            name="original_filename_back",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
    ]
