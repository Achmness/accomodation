"""Purge private identity/owner-application documents after retention expires.

Documents are kept while an account is active. Rejected verifications and
applications, and documents belonging to closed (deactivated) accounts, are
purged after ``settings.DOCUMENT_RETENTION_DAYS`` (90 days by default). Audit
rows (``AdminDecisionLog`` and ``DocumentAccessLog``) are retained separately.

Run on a schedule::

    python manage.py purge_expired_documents
"""

from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand
from django.utils import timezone

from core.models import IdentityVerification, OwnerApplication
from core.verification import delete_document


class Command(BaseCommand):
    help = "Delete private identity/owner-application documents past retention."

    def add_arguments(self, parser):
        parser.add_argument(
            "--days",
            type=int,
            default=settings.DOCUMENT_RETENTION_DAYS,
            help="Override the retention window in days.",
        )

    def handle(self, *args, **options):
        days = max(0, options["days"])
        cutoff = timezone.now() - timedelta(days=days)
        purged = 0

        verifications = IdentityVerification.objects.filter(
            purged_at__isnull=True
        ).select_related("user")
        for row in verifications:
            reject_expired = (
                row.status == "rejected"
                and row.reviewed_at is not None
                and row.reviewed_at <= cutoff
            )
            account_closed = (
                not row.user.is_active
                and row.user.account_status != "active"
            )
            if not (reject_expired or account_closed):
                continue
            if row.status == "approved" and not account_closed:
                continue
            delete_document(row.document)
            delete_document(row.document_back)
            row.purged_at = timezone.now()
            row.save(update_fields=("purged_at",))
            purged += 1

        applications = OwnerApplication.objects.filter(
            purged_at__isnull=True
        ).select_related("user")
        for row in applications:
            reject_expired = (
                row.status == "rejected"
                and row.reviewed_at is not None
                and row.reviewed_at <= cutoff
            )
            account_closed = (
                not row.user.is_active
                and row.user.account_status != "active"
            )
            if not (reject_expired or account_closed):
                continue
            delete_document(row.id_document)
            delete_document(row.proof_document)
            row.purged_at = timezone.now()
            row.save(update_fields=("purged_at",))
            purged += 1

        self.stdout.write(
            self.style.SUCCESS(
                f"Document retention complete: {purged} document set(s) purged "
                f"using a {days}-day window."
            )
        )
