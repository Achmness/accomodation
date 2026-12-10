from django.core.management.base import BaseCommand

from core.models import OwnerApplication


class Command(BaseCommand):
    help = "Safely repair approved owner applications whose account role is still Seeker."

    def add_arguments(self, parser):
        parser.add_argument(
            "--apply",
            action="store_true",
            help="Apply only validated repairs; without this flag the command is a dry run.",
        )

    def handle(self, *args, **options):
        candidates = OwnerApplication.objects.select_related("user", "reviewed_by").filter(
            status="approved",
            user__role="seeker",
            reviewed_by__isnull=False,
            reviewed_at__isnull=False,
        )
        repaired = 0
        skipped = 0
        for application in candidates.order_by("id"):
            has_proof = bool(application.proof_document) and not application.purged_at
            has_identity = bool(application.id_document or application.id_reused_verified_identity)
            if not (has_proof and has_identity):
                skipped += 1
                self.stdout.write(
                    self.style.WARNING(
                        f"Skipped application #{application.pk}: required documents are unavailable."
                    )
                )
                continue
            self.stdout.write(
                f"Validated application #{application.pk} for {application.user.email}."
            )
            if options["apply"]:
                application.user.role = "owner"
                application.user.owner_application_status = "approved"
                application.user.owner_rejection_reason = ""
                application.user.save(
                    update_fields=("role", "owner_application_status", "owner_rejection_reason")
                )
                repaired += 1
        mode = "Repaired" if options["apply"] else "Validated"
        self.stdout.write(self.style.SUCCESS(f"{mode} {repaired if options['apply'] else repaired + (candidates.count() - skipped)}; skipped {skipped}."))
