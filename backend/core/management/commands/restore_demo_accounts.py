from django.core.management.base import BaseCommand

from core.demo_accounts import DEMO_ACCOUNTS
from core.models import User


class Command(BaseCommand):
    help = "Create or repair the MinglaRent demo login accounts without changing other users."

    def handle(self, *args, **options):
        for account in DEMO_ACCOUNTS:
            user, created = User.objects.get_or_create(
                email=account["email"],
                defaults={
                    "name": account["label"],
                    "role": account["role"],
                },
            )
            user.name = account["label"]
            user.role = account["role"]
            user.is_active = True
            user.account_status = "active"
            if account["role"] == "owner":
                user.owner_application_status = "approved"
            user.set_password(account["password"])
            user.save(update_fields=(
                "name", "role", "is_active", "account_status",
                "owner_application_status", "password",
            ))
            action = "Created" if created else "Repaired"
            self.stdout.write(f"{action} {account['role']} account: {account['email']}")

        self.stdout.write(self.style.SUCCESS("Demo accounts are ready for login."))
