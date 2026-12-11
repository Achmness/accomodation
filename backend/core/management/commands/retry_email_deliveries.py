from django.core.management.base import BaseCommand

from ...emailing import retry_failed_email_deliveries


class Command(BaseCommand):
    help = "Retry failed MinglaRent transactional email deliveries."

    def handle(self, *args, **options):
        count = retry_failed_email_deliveries()
        self.stdout.write(self.style.SUCCESS(f"Retried {count} email delivery(ies)."))
