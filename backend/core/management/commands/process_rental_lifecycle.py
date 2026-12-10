"""Run the server-side rental lifecycle jobs on a schedule.

There is no background worker in this project, so the same jobs also run
lazily at authenticated API entry points. Configure this command with cron (or
any scheduler) to expire unpaid reservations promptly even when nobody is
browsing::

    python manage.py process_rental_lifecycle

The command is idempotent: notifications are deduplicated per user/event and
already-processed bookings are skipped.
"""

from django.core.management.base import BaseCommand
from django.utils import timezone

from core.lifecycle import process_rental_lifecycle


class Command(BaseCommand):
    help = "Expire unpaid reservations, activate due rentals, and send reminders."

    def add_arguments(self, parser):
        parser.add_argument(
            "--date",
            help="Override the reference date (YYYY-MM-DD) for testing or backfills.",
        )

    def handle(self, *args, **options):
        today = timezone.localdate()
        raw_date = options.get("date")
        if raw_date:
            from datetime import date

            try:
                today = date.fromisoformat(raw_date)
            except ValueError as exc:
                raise SystemExit(f"Invalid --date value: {raw_date}") from exc
        result = process_rental_lifecycle(today=today)
        self.stdout.write(
            self.style.SUCCESS(
                "Rental lifecycle complete for "
                f"{today.isoformat()}: "
                f"{result['expired']} expired, "
                f"{result['activated']} activated, "
                f"{result['reminders']} reminder(s)."
            )
        )
