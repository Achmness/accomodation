from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0034_user_login_state_emailverificationcode")]

    operations = [
        migrations.AddField(
            model_name="ownerapplication",
            name="barangay",
            field=models.CharField(default="", max_length=80),
            preserve_default=False,
        ),
        migrations.AddField(
            model_name="ownerapplication",
            name="city",
            field=models.CharField(default="Minglanilla", max_length=80),
        ),
        migrations.AddField(
            model_name="ownerapplication",
            name="id_document_back",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="ownerapplication",
            name="id_original_filename_back",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
    ]
