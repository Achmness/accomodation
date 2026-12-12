from datetime import date, timedelta

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from core.demo_accounts import DEMO_ACCOUNTS
from core.models import Accommodation, Booking, Inquiry, Room, StaffAssignment, StaffPermission, User


class Command(BaseCommand):
    help = "Create the MinglaRent sample accounts and listings."

    @transaction.atomic
    def handle(self, *args, **options):
        if User.objects.exists():
            raise CommandError("The database already contains users; no demo data was added.")

        def user(name, email, password, role):
            return User.objects.create_user(name=name, email=email, password=password, role=role)

        for account in DEMO_ACCOUNTS:
            user(account["label"], account["email"], account["password"], account["role"])

        maria = User.objects.get(email="maria@staybnb.test")
        juan = user("Juan Dela Cruz", "juan@staybnb.test", "Owner#2026", "owner")
        pedro = User.objects.get(email="pedro@staybnb.test")
        ana = User.objects.get(email="ana@staybnb.test")
        luis = user("Luis Tan", "luis@staybnb.test", "Seeker#2026", "seeker")

        def accommodation(owner, name, property_type, address, city, price, lat, lng, featured=False):
            return Accommodation.objects.create(
                owner=owner, name=name, type=property_type,
                description=f"{name}: clean, secure and close to schools, offices and transport.",
                address=address, city=city, price=price, lat=lat, lng=lng,
                approval_status="approved", featured=featured,
            )

        abc = accommodation(maria, "ABC Apartment", "Apartment", "A. S. Fortuna St",
                            "Mandaue City", 6500, 10.3236, 123.9223, True)
        accommodation(maria, "Sunrise Boarding House", "Boarding house", "Osmena Blvd",
                      "Cebu City", 3200, 10.3157, 123.8854, True)
        accommodation(maria, "Lahug Residences", "Apartment", "Salinas Drive",
                      "Cebu City", 8800, 10.3326, 123.9068, True)
        accommodation(juan, "Banilad Student Dorm", "Dormitory", "Gov. M. Cuenco Ave",
                      "Cebu City", 2400, 10.3410, 123.9120)
        accommodation(juan, "Talamban Family House", "House", "Talamban Road",
                      "Cebu City", 14500, 10.3600, 123.9150)
        accommodation(juan, "Mactan Studio Row", "Apartment", "Pajo",
                      "Lapu-Lapu City", 5200, 10.3103, 123.9494)

        rooms = [
            Room.objects.create(
                accommodation=abc, label=f"Room {number}", price=6500,
                status=("available" if number <= 3 else "occupied" if number <= 8 else "maintenance"),
            )
            for number in range(1, 10)
        ]
        assignment = StaffAssignment.objects.create(staff=pedro, accommodation=abc)
        StaffPermission.objects.create(assignment=assignment, code="manage_requests")
        for seeker in (ana, luis, ana):
            Booking.objects.create(
                accommodation=abc, room=rooms[0], seeker=seeker,
                move_in=date.today() + timedelta(days=14),
                note="Looking for a quiet room near work.",
                monthly_rent_snapshot=rooms[0].price,
            )
        for number in range(5):
            Inquiry.objects.create(
                accommodation=abc, name=f"Guest {number + 1}",
                email=f"guest{number + 1}@example.com",
                message="Is parking included, and are pets allowed?",
            )
        self.stdout.write(self.style.SUCCESS("Demo data created."))
