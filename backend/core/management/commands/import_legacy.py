import os
import shutil
import sqlite3
from datetime import date
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from core.models import Accommodation, Booking, Inquiry, Room, StaffAssignment, User


class Command(BaseCommand):
    help = "Copy data from the previous Flask SQLite database into the Django database."

    def add_arguments(self, parser):
        parser.add_argument(
            "--source",
            default=os.getenv("LEGACY_DATABASE", str(settings.BASE_DIR / "instance" / "staybnb.db")),
            help="Path to the existing Flask SQLite database.",
        )

    def handle(self, *args, **options):
        source = options["source"]
        if not os.path.isfile(source):
            raise CommandError(f"Legacy database not found: {source}")
        legacy = sqlite3.connect(source)
        legacy.row_factory = sqlite3.Row
        try:
            with transaction.atomic():
                counts = {
                    "users": self.copy_users(legacy),
                    "accommodations": self.copy_accommodations(legacy),
                    "rooms": self.copy_rooms(legacy),
                    "staff assignments": self.copy_staff_assignments(legacy),
                    "inquiries": self.copy_inquiries(legacy),
                    "bookings": self.copy_bookings(legacy),
                }
                self.copy_legacy_images()
        except sqlite3.Error as exc:
            raise CommandError(f"Could not read the legacy database: {exc}") from exc
        finally:
            legacy.close()
        self.stdout.write(self.style.SUCCESS(
            "Imported " + ", ".join(f"{count} {name}" for name, count in counts.items()) + "."
        ))

    @staticmethod
    def copy_legacy_images():
        old_uploads = settings.BASE_DIR / "static" / "uploads"
        new_uploads = settings.MEDIA_ROOT / "uploads"
        if not old_uploads.is_dir():
            return
        for image in Accommodation.objects.exclude(image__isnull=True).exclude(image="").values_list("image", flat=True):
            filename = Path(image).name
            source = old_uploads / filename
            destination = new_uploads / filename
            if source.is_file() and not destination.exists():
                new_uploads.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, destination)

    @staticmethod
    def rows(connection, table):
        return connection.execute(f"SELECT * FROM {table} ORDER BY id").fetchall()

    def copy_users(self, source):
        existing = set(User.objects.values_list("id", flat=True))
        users = [
            User(
                id=row["id"], name=row["name"], email=row["email"], password=row["password_hash"],
                role=row["role"], is_active=bool(row["active"]),
            )
            for row in self.rows(source, "users") if row["id"] not in existing
        ]
        User.objects.bulk_create(users)
        return len(users)

    def copy_accommodations(self, source):
        existing = set(Accommodation.objects.values_list("id", flat=True))
        items = [
            Accommodation(
                id=row["id"], owner_id=row["owner_id"], name=row["name"], type=row["type"],
                description=row["description"] or "", facilities=row["facilities"] or "",
                rules=row["rules"] or "", address=row["address"] or "", city=row["city"] or "",
                price=row["price"], lat=row["lat"], lng=row["lng"], image=row["image"],
                status=row["status"], featured=bool(row["featured"]),
            )
            for row in self.rows(source, "accommodations") if row["id"] not in existing
        ]
        Accommodation.objects.bulk_create(items)
        return len(items)

    def copy_rooms(self, source):
        existing = set(Room.objects.values_list("id", flat=True))
        items = [
            Room(
                id=row["id"], accommodation_id=row["accommodation_id"], label=row["label"],
                price=row["price"], status=row["status"],
            )
            for row in self.rows(source, "rooms") if row["id"] not in existing
        ]
        Room.objects.bulk_create(items)
        return len(items)

    def copy_staff_assignments(self, source):
        existing = set(StaffAssignment.objects.values_list("id", flat=True))
        items = [
            StaffAssignment(
                id=row["id"], staff_id=row["staff_id"], accommodation_id=row["accommodation_id"],
                can_edit_details=bool(row["can_edit_details"]),
                can_edit_location=bool(row["can_edit_location"]),
            )
            for row in self.rows(source, "staff_assignments") if row["id"] not in existing
        ]
        StaffAssignment.objects.bulk_create(items)
        return len(items)

    def copy_inquiries(self, source):
        existing = set(Inquiry.objects.values_list("id", flat=True))
        items = [
            Inquiry(
                id=row["id"], accommodation_id=row["accommodation_id"], seeker_id=row["seeker_id"],
                name=row["name"], email=row["email"], message=row["message"], status=row["status"],
            )
            for row in self.rows(source, "inquiries") if row["id"] not in existing
        ]
        Inquiry.objects.bulk_create(items)
        return len(items)

    def copy_bookings(self, source):
        existing = set(Booking.objects.values_list("id", flat=True))
        items = [
            Booking(
                id=row["id"], accommodation_id=row["accommodation_id"], room_id=row["room_id"],
                seeker_id=row["seeker_id"], move_in=date.fromisoformat(row["move_in"]),
                note=row["note"] or "", status=row["status"],
            )
            for row in self.rows(source, "bookings") if row["id"] not in existing
        ]
        Booking.objects.bulk_create(items)
        return len(items)
