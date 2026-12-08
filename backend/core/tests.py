import json
import os
import re
import tempfile
import time
from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import patch
from types import SimpleNamespace

import requests
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from django.core import mail
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings
from django.test.client import MULTIPART_CONTENT, encode_multipart
from django.utils import timezone

from .models import Accommodation, Booking, EmailChangeRequest, Inquiry, Payment, PaymentReceipt, PaymentSchedule, PaymentWebhookEvent, PropertyImage, RentalPricing, Review, Room, SeekerPreference, StaffAssignment, StaffPermission, User
from .rental import add_months, create_move_in_payment
from .views import _distance_to_minglanilla_boundary_meters, point_in_minglanilla, snap_to_minglanilla


class StaybnbApiTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            "owner@example.test", "Owner", "password-123", role="owner"
        )
        self.staff = User.objects.create_user(
            "staff@example.test", "Staff", "password-123", role="staff"
        )
        self.seeker = User.objects.create_user(
            "seeker@example.test", "Seeker", "password-123", role="seeker"
        )
        self.accommodation = Accommodation.objects.create(
            owner=self.owner,
            name="Sample House",
            type="Boarding house",
            city="Minglanilla",
            price=5000,
            lat=10.26,
            lng=123.79,
            approval_status="approved",
        )
        self.room = Room.objects.create(
            accommodation=self.accommodation, label="Room 1", price=5000
        )
        assignment = StaffAssignment.objects.create(
            staff=self.staff, accommodation=self.accommodation
        )
        StaffPermission.objects.create(assignment=assignment, code="edit_location")

    def test_long_legacy_password_hash_round_trips(self):
        user = User.objects.create_user(
            "legacy@example.test", "Legacy User", "password-123", role="seeker"
        )
        legacy_hash = f"scrypt:32768:8:1${'s' * 16}${'0' * 128}"

        user.password = legacy_hash
        user.save(update_fields=["password"])
        user.refresh_from_db()

        self.assertEqual(user.password, legacy_hash)

    def post_json(self, path, body):
        return self.client.post(
            path, data=json.dumps(body), content_type="application/json"
        )

    def test_public_home_and_property_filters(self):
        home = self.client.get("/api/home/")
        self.assertEqual(home.status_code, 200)
        self.assertEqual(home.json()["stats"]["listings"], 1)

        results = self.client.get("/api/properties/?q=Sample&type=Boarding%20house")
        self.assertEqual(results.status_code, 200)
        self.assertEqual([item["name"] for item in results.json()["results"]], ["Sample House"])

    def test_staff_can_move_pin_but_cannot_edit_listing_details(self):
        self.client.force_login(self.staff)
        response = self.post_json(
            f"/api/dashboard/accommodations/{self.accommodation.id}/",
            {"name": "Changed Name", "lat": 10.25, "lng": 123.78},
        )
        self.assertEqual(response.status_code, 200)
        self.accommodation.refresh_from_db()
        self.assertEqual(self.accommodation.name, "Sample House")
        self.assertEqual(self.accommodation.lat, 10.25)

        denied = self.client.delete(
            f"/api/dashboard/accommodations/{self.accommodation.id}/"
        )
        self.assertEqual(denied.status_code, 403)

    def test_property_create_rejects_coordinates_outside_minglanilla(self):
        self.client.force_login(self.owner)
        response = self.post_json("/api/dashboard/accommodations/", {
            "name": "Outside Stay", "city": "Minglanilla", "lat": 10.21, "lng": 123.76,
        })
        self.assertEqual(response.status_code, 400)
        self.assertIn("outside the service area", response.json()["error"])
        self.assertFalse(Accommodation.objects.filter(name="Outside Stay").exists())

    def test_property_update_rejects_coordinates_outside_minglanilla(self):
        self.client.force_login(self.owner)
        response = self.post_json(
            f"/api/dashboard/accommodations/{self.accommodation.id}/",
            {"lat": 10.29, "lng": 123.83},
        )
        self.assertEqual(response.status_code, 400)
        self.accommodation.refresh_from_db()
        self.assertEqual((self.accommodation.lat, self.accommodation.lng), (10.26, 123.79))

    def test_featured_toggle_is_admin_only_and_limited_to_six(self):
        denied = self.post_json(f"/api/dashboard/accommodations/{self.accommodation.id}/featured/", {"featured": True})
        self.assertEqual(denied.status_code, 403)
        admin = User.objects.create_user("admin-feature@example.test", "Admin", "password-123", role="admin")
        [
            Accommodation.objects.create(
                owner=self.owner,
                name=f"Feature {index}",
                approval_status="approved",
                featured=True,
            )
            for index in range(5)
        ]
        self.client.force_login(admin)
        accepted = self.post_json(f"/api/dashboard/accommodations/{self.accommodation.id}/featured/", {"featured": True})
        self.assertEqual(accepted.status_code, 200, accepted.content)
        seventh = Accommodation.objects.create(
            owner=self.owner, name="Seventh", approval_status="approved"
        )
        rejected = self.post_json(f"/api/dashboard/accommodations/{seventh.id}/featured/", {"featured": True})
        self.assertEqual(rejected.status_code, 409)
        self.assertEqual(rejected.json()["error"], "Maximum of 6 featured properties reached. Unfeature another listing first.")
        self.assertFalse(Accommodation.objects.get(pk=seventh.pk).featured)

    def test_cover_replacement_removes_previous_cover(self):
        old = PropertyImage.objects.create(accommodation=self.accommodation, image="uploads/old-cover.png", is_cover=True)
        png = (
            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
            b"\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00"
            b"\x1f\x15\xc4\x89\x00\x00\x00\x0bIDATx\x9cc``\x00\x02\x00\x00\x05\x00\x01"
            b"\xa5\xf6E\x40\x00\x00\x00\x00IEND\xaeB`\x82"
        )
        self.client.force_login(self.owner)
        with tempfile.TemporaryDirectory() as media_root, override_settings(MEDIA_ROOT=media_root):
            response = self.client.patch(
                f"/api/dashboard/accommodations/{self.accommodation.id}/",
                data=encode_multipart("BoUnDaRyStRiNg", {
                    "replace_cover": "1",
                    "images": SimpleUploadedFile("new.png", png, content_type="image/png"),
                }),
                content_type=MULTIPART_CONTENT,
            )
            self.assertEqual(response.status_code, 200, response.content)
            self.assertFalse(PropertyImage.objects.filter(pk=old.pk).exists())
            covers = PropertyImage.objects.filter(accommodation=self.accommodation, is_cover=True)
            self.assertEqual(covers.count(), 1)
            self.assertTrue(covers.get().image.endswith(".png"))

    def test_property_update_snaps_rounding_outside_boundary_inward(self):
        self.client.force_login(self.owner)
        lat = (10.281530852 + 10.262644812) / 2 - 0.00001
        lng = (123.751157848 + 123.757528013) / 2
        response = self.post_json(
            f"/api/dashboard/accommodations/{self.accommodation.id}/",
            {"lat": lat, "lng": lng},
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.accommodation.refresh_from_db()
        self.assertTrue(point_in_minglanilla(self.accommodation.lat, self.accommodation.lng))

    def test_minglanilla_polygon_covers_coastal_and_upland_barangay_sites(self):
        barangay_sites = (
            (10.324118, 123.764307, "Camp 7"),
            (10.310888, 123.754777, "Camp 8"),
            (10.278599, 123.785713, "Manduang"),
            (10.259586, 123.782377, "Cadulawan"),
            (10.303146, 123.791698, "Cuanos"),
            (10.261197, 123.763632, "Guindaruhan"),
            (10.239578, 123.802960, "Calajo-an"),
            (10.238873, 123.791376, "Tulay"),
            (10.232320, 123.783687, "Tungkop"),
            (10.244621, 123.813624, "Tungkil"),
            (10.252153, 123.806297, "Pakigne"),
            (10.254815, 123.810005, "Linao"),
            (10.257778, 123.790428, "Vito"),
        )
        for lat, lng, barangay in barangay_sites:
            with self.subTest(barangay=barangay):
                self.assertTrue(point_in_minglanilla(lat, lng))

    def test_outside_city_pins_snap_to_nearest_minglanilla_edge(self):
        outside_points = ((10.21, 123.76), (10.29, 123.83))  # Naga and Talisay sides
        for lat, lng in outside_points:
            with self.subTest(lat=lat, lng=lng):
                snapped_lat, snapped_lng = snap_to_minglanilla(lat, lng)
                self.assertTrue(point_in_minglanilla(snapped_lat, snapped_lng))
                self.assertLessEqual(
                    _distance_to_minglanilla_boundary_meters(snapped_lat, snapped_lng),
                    1.1,
                )

    def test_seeker_can_send_inquiry_and_booking_request(self):
        inquiry = self.post_json(
            f"/api/properties/{self.accommodation.id}/inquiries/",
            {"name": "Visitor", "email": "visitor@example.test", "message": "Is parking available?"},
        )
        self.assertEqual(inquiry.status_code, 201)
        self.assertEqual(Inquiry.objects.count(), 1)

        self.client.force_login(self.seeker)
        booking = self.post_json(
            f"/api/properties/{self.accommodation.id}/bookings/",
            {
                "move_in": (date.today() + timedelta(days=14)).isoformat(),
                "room_id": self.room.id,
                "note": "Near my workplace.",
            },
        )
        self.assertEqual(booking.status_code, 201)
        self.assertEqual(Booking.objects.count(), 1)

    def test_booking_request_with_unavailable_selected_room_is_rejected(self):
        self.client.force_login(self.seeker)
        self.room.status = "occupied"
        self.room.save(update_fields=["status"])

        response = self.post_json(
            f"/api/properties/{self.accommodation.id}/bookings/",
            {
                "move_in": (date.today() + timedelta(days=14)).isoformat(),
                "room_id": self.room.id,
            },
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(Booking.objects.count(), 0)

    def create_booking_request(self, accommodation, room=None, guests=1):
        self.client.force_login(self.seeker)
        payload = {
            "move_in": (date.today() + timedelta(days=14)).isoformat(),
            "guest_count": guests,
            "rental_period": "monthly",
            "rental_duration": 1,
        }
        if room:
            payload["room_id"] = room.id
        return self.post_json(f"/api/properties/{accommodation.id}/bookings/", payload)

    def approve_booking(self, booking_id):
        self.client.force_login(self.owner)
        return self.post_json("/api/dashboard/requests/", {
            "kind": "booking", "id": booking_id, "status": "approved",
        })

    def test_boarding_house_approval_uses_shared_capacity_slots(self):
        self.accommodation.type = "Boarding house"
        self.accommodation.save(update_fields=["type"])
        self.room.max_occupants = 2
        self.room.save(update_fields=["max_occupants"])
        second_room = Room.objects.create(accommodation=self.accommodation, label="Room 2", price=4200, max_occupants=3)
        first = self.create_booking_request(self.accommodation, self.room, guests=1)
        self.assertEqual(first.status_code, 201, first.content)
        self.assertEqual(self.approve_booking(first.json()["id"]).status_code, 200)
        self.room.refresh_from_db()
        second_room.refresh_from_db()
        # Boarding House rooms share max_occupants slots, so one of two
        # remaining slots keeps the room available.
        self.assertEqual(self.room.status, "available")
        self.assertEqual(second_room.status, "available")
        second = self.create_booking_request(self.accommodation, self.room, guests=1)
        self.assertEqual(second.status_code, 201, second.content)
        self.assertEqual(self.approve_booking(second.json()["id"]).status_code, 200)
        self.room.refresh_from_db()
        self.assertEqual(self.room.status, "occupied")
        blocked = self.create_booking_request(self.accommodation, self.room, guests=1)
        self.assertEqual(blocked.status_code, 400)

    def test_capacity_validation_uses_singular_slot_label(self):
        self.accommodation.type = "Boarding house"
        self.accommodation.save(update_fields=["type"])
        self.room.max_occupants = 2
        self.room.save(update_fields=["max_occupants"])
        first = self.create_booking_request(self.accommodation, self.room, guests=1)
        self.assertEqual(first.status_code, 201, first.content)
        self.assertEqual(self.approve_booking(first.json()["id"]).status_code, 200)
        blocked = self.create_booking_request(self.accommodation, self.room, guests=2)
        self.assertEqual(blocked.status_code, 400)
        self.assertEqual(blocked.json()["error"], "This room has only 1 slot remaining.")

    def test_dormitory_books_shared_slots_and_releases_them_on_cancellation(self):
        self.accommodation.type = "Dormitory"
        self.accommodation.save(update_fields=["type"])
        self.room.max_occupants = 5
        self.room.save(update_fields=["max_occupants"])
        first = self.create_booking_request(self.accommodation, self.room, guests=2)
        self.assertEqual(first.status_code, 201, first.content)
        self.assertEqual(self.approve_booking(first.json()["id"]).status_code, 200)
        self.room.refresh_from_db()
        self.assertEqual(self.room.status, "available")
        second = self.create_booking_request(self.accommodation, self.room, guests=3)
        self.assertEqual(second.status_code, 201, second.content)
        self.assertEqual(self.approve_booking(second.json()["id"]).status_code, 200)
        self.room.refresh_from_db()
        self.assertEqual(self.room.status, "occupied")
        full = self.create_booking_request(self.accommodation, self.room, guests=1)
        self.assertEqual(full.status_code, 400)
        self.client.force_login(self.owner)
        cancelled = self.post_json("/api/dashboard/requests/", {
            "kind": "booking", "id": first.json()["id"], "status": "cancelled",
        })
        self.assertEqual(cancelled.status_code, 200, cancelled.content)
        self.room.refresh_from_db()
        self.assertEqual(self.room.status, "available")

    def test_house_booking_uses_property_capacity_and_releases_on_cancel(self):
        house = Accommodation.objects.create(
            owner=self.owner, name="House A", type="House", city="Minglanilla",
            price=12000, max_occupants=4, approval_status="approved",
        )
        too_many = self.create_booking_request(house, guests=5)
        self.assertEqual(too_many.status_code, 400)
        request = self.create_booking_request(house, guests=4)
        self.assertEqual(request.status_code, 201, request.content)
        self.assertEqual(self.approve_booking(request.json()["id"]).status_code, 200)
        self.assertEqual(self.create_booking_request(house, guests=1).status_code, 400)
        self.client.force_login(self.owner)
        cancelled = self.post_json("/api/dashboard/requests/", {
            "kind": "booking", "id": request.json()["id"], "status": "cancelled",
        })
        self.assertEqual(cancelled.status_code, 200, cancelled.content)
        detail = self.client.get(f"/api/properties/{house.id}/").json()["property"]
        self.assertEqual(detail["available"], 1)

    def test_apartment_units_are_independently_reserved(self):
        self.accommodation.type = "Apartment"
        self.accommodation.save(update_fields=["type"])
        self.room.label = "Unit 101"
        self.room.max_occupants = 4
        self.room.save(update_fields=["label", "max_occupants"])
        second = Room.objects.create(accommodation=self.accommodation, label="Unit 102", price=6000, max_occupants=3)
        request = self.create_booking_request(self.accommodation, self.room, guests=2)
        self.assertEqual(request.status_code, 201, request.content)
        self.assertEqual(self.approve_booking(request.json()["id"]).status_code, 200)
        self.room.refresh_from_db()
        second.refresh_from_db()
        self.assertEqual(self.room.status, "occupied")
        self.assertEqual(second.status, "available")
        self.assertEqual(self.create_booking_request(self.accommodation, self.room, guests=1).status_code, 400)

    def test_owner_can_review_and_approve_booking_request(self):
        self.client.force_login(self.seeker)
        response = self.post_json(
            f"/api/properties/{self.accommodation.id}/bookings/",
            {
                "move_in": (date.today() + timedelta(days=14)).isoformat(),
                "room_id": self.room.id,
                "note": "Near my workplace.",
            },
        )
        self.assertEqual(response.status_code, 201)
        booking_id = response.json()["id"]

        self.client.force_login(self.owner)
        dashboard = self.client.get("/api/dashboard/")
        self.assertEqual(dashboard.status_code, 200)
        self.assertEqual(dashboard.json()["booking_requests"][0]["id"], booking_id)

        decision = self.post_json(
            "/api/dashboard/requests/",
            {"kind": "booking", "id": booking_id, "status": "approved"},
        )
        self.assertEqual(decision.status_code, 200)
        self.room.refresh_from_db()
        self.assertEqual(self.room.status, "occupied")
        self.assertEqual(PaymentSchedule.objects.filter(booking_id=booking_id).count(), 1)

        second_booking = Booking.objects.create(
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.seeker,
            move_in=date.today() + timedelta(days=21),
        )
        conflict = self.post_json(
            "/api/dashboard/requests/",
            {"kind": "booking", "id": second_booking.id, "status": "approved"},
        )
        self.assertEqual(conflict.status_code, 409)
        second_booking.refresh_from_db()
        self.assertEqual(second_booking.status, "pending")

    def test_staff_cannot_decide_booking(self):
        booking = Booking.objects.create(
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.seeker,
            move_in=date.today() + timedelta(days=14),
        )
        self.client.force_login(self.staff)
        response = self.post_json(
            "/api/dashboard/requests/",
            {"kind": "booking", "id": booking.id, "status": "approved"},
        )
        self.assertEqual(response.status_code, 403)
        booking.refresh_from_db()
        self.assertEqual(booking.status, "pending")

    def test_monthly_room_price_creates_one_pre_move_in_payment(self):
        self.room.price = 125
        self.room.save(update_fields=["price"])
        RentalPricing.objects.create(accommodation=self.accommodation, room=self.room, period="daily", price=Decimal("125.50"), minimum_duration=2)
        self.client.force_login(self.seeker)
        start = date.today() + timedelta(days=14)
        response = self.post_json(f"/api/properties/{self.accommodation.id}/bookings/", {
            "move_in": start.isoformat(), "room_id": self.room.id, "rental_period": "daily", "rental_duration": 3,
        })
        self.assertEqual(response.status_code, 201, response.content)
        booking = Booking.objects.get(pk=response.json()["id"])
        self.assertEqual(booking.rental_period, "monthly")
        self.assertEqual(booking.rental_total_amount, Decimal("375"))
        self.assertEqual(booking.rental_end, add_months(start, 3))
        booking.status = "approved"
        booking.save(update_fields=["status"])
        payment = create_move_in_payment(booking)
        self.assertEqual(PaymentSchedule.objects.filter(booking=booking).count(), 1)
        self.assertEqual(payment.amount_due, booking.rental_total_amount)
        self.assertEqual(payment.due_date, start - timedelta(days=1))

    def test_move_in_payment_is_full_rent_and_allows_late_cash_report_only(self):
        booking = Booking.objects.create(
            accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today() + timedelta(days=5), rental_total_amount=Decimal("1500"),
            status="approved",
        )
        payment = create_move_in_payment(booking)
        self.assertEqual(payment.amount_due, Decimal("1500"))
        self.assertEqual(payment.due_date, booking.move_in - timedelta(days=1))
        self.assertEqual(PaymentSchedule.objects.filter(booking=booking).count(), 1)

        self.client.force_login(self.seeker)
        accepted = self.post_json(f"/api/payments/bookings/{booking.id}/cash/", {})
        self.assertEqual(accepted.status_code, 201, accepted.content)
        self.assertEqual(Payment.objects.get(booking=booking).amount, Decimal("1500"))

        switched = self.post_json(f"/api/payments/bookings/{booking.id}/xendit/", {})
        self.assertEqual(switched.status_code, 409)
        self.assertIn("already pending", switched.json()["error"])

        late = Booking.objects.create(
            accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today() - timedelta(days=1), rental_total_amount=Decimal("500"),
            status="approved",
        )
        online_rejected = self.post_json(f"/api/payments/bookings/{late.id}/xendit/", {})
        self.assertEqual(online_rejected.status_code, 409)
        self.assertIn("Payment overdue", online_rejected.json()["error"])
        cash_reported = self.post_json(f"/api/payments/bookings/{late.id}/cash/", {})
        self.assertEqual(cash_reported.status_code, 201, cash_reported.content)
        self.assertEqual(Payment.objects.get(booking=late).status, "pending")

    def test_payments_list_backfills_a_missing_move_in_payment(self):
        booking = Booking.objects.create(
            accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today() + timedelta(days=5), rental_total_amount=Decimal("900"),
            status="approved",
        )
        self.assertFalse(PaymentSchedule.objects.filter(booking=booking).exists())

        self.client.force_login(self.seeker)
        response = self.client.get("/api/payments/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Cache-Control"], "no-store")
        row = next(item for item in response.json()["bookings"] if item["id"] == booking.id)
        self.assertEqual(Decimal(row["amount_due"]), Decimal("900"))
        self.assertEqual(row["property_id"], self.accommodation.id)
        self.assertTrue(row["can_pay"])
        self.assertEqual(PaymentSchedule.objects.filter(booking=booking).count(), 1)

    def test_calendar_month_clamping(self):
        self.assertEqual(add_months(date(2027, 1, 31), 1), date(2027, 2, 28))
        self.assertEqual(add_months(date(2028, 1, 31), 1), date(2028, 2, 29))
        self.assertEqual(add_months(date(2027, 1, 31), 2), date(2027, 3, 31))

    def test_gallery_image_list_and_category_filter_use_database_rows(self):
        PropertyImage.objects.create(accommodation=self.accommodation, image="uploads/room.jpg", category="room", caption="Bedroom")
        PropertyImage.objects.create(accommodation=self.accommodation, image="uploads/bathroom.jpg", category="bathroom")
        all_images = self.client.get(f"/api/properties/{self.accommodation.id}/images/")
        self.assertEqual(all_images.status_code, 200)
        self.assertEqual(len(all_images.json()["images"]), 2)
        room_images = self.client.get(f"/api/properties/{self.accommodation.id}/images/?category=room")
        self.assertEqual([image["caption"] for image in room_images.json()["images"]], ["Bedroom"])

    def test_room_photo_upload_accepts_per_file_captions_and_categories(self):
        png = (
            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
            b"\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00"
            b"\x1f\x15\xc4\x89\x00\x00\x00\x0bIDATx\x9cc``\x00\x02\x00\x00\x05\x00\x01"
            b"\xa5\xf6E\x40\x00\x00\x00\x00IEND\xaeB`\x82"
        )
        self.client.force_login(self.owner)
        with tempfile.TemporaryDirectory() as media_root, override_settings(MEDIA_ROOT=media_root):
            response = self.client.post(
                f"/api/properties/{self.accommodation.id}/images/",
                data={
                    "room_id": str(self.room.id),
                    "images": [
                        SimpleUploadedFile("one.png", png, content_type="image/png"),
                        SimpleUploadedFile("two.png", png, content_type="image/png"),
                    ],
                    "captions": ["First photo", "Second photo"],
                    "categories": ["room", "bathroom"],
                },
            )
            self.assertEqual(response.status_code, 201, response.content)
            rows = list(
                PropertyImage.objects.filter(accommodation=self.accommodation).order_by(
                    "sort_order", "id"
                )
            )
            self.assertEqual([row.caption for row in rows], ["First photo", "Second photo"])
            self.assertEqual([row.category for row in rows], ["room", "bathroom"])
            self.assertTrue(all(row.room_id == self.room.id for row in rows))

    def test_room_photo_upload_rejects_files_over_two_megabytes(self):
        oversized = SimpleUploadedFile(
            "too-big.png",
            b"\x89PNG\r\n\x1a\n" + b"0" * (2 * 1024 * 1024),
            content_type="image/png",
        )
        self.client.force_login(self.owner)
        response = self.client.post(
            f"/api/properties/{self.accommodation.id}/images/",
            data={"room_id": str(self.room.id), "images": [oversized]},
        )
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("2 MB", response.json()["error"])
        self.assertIn("too-big.png", response.json()["error"])
        self.assertFalse(
            PropertyImage.objects.filter(accommodation=self.accommodation).exists()
        )

    def test_room_photo_upload_accepts_files_at_exact_two_megabytes(self):
        exact_limit = b"\x89PNG\r\n\x1a\n" + b"0" * (2 * 1024 * 1024 - 8)
        upload = SimpleUploadedFile("exact-2mb.png", exact_limit, content_type="image/png")
        self.client.force_login(self.owner)
        with tempfile.TemporaryDirectory() as media_root, override_settings(MEDIA_ROOT=media_root):
            response = self.client.post(
                f"/api/properties/{self.accommodation.id}/images/",
                data={"room_id": str(self.room.id), "images": [upload]},
            )
            self.assertEqual(response.status_code, 201, response.content)
            self.assertEqual(
                PropertyImage.objects.filter(accommodation=self.accommodation, room=self.room).count(),
                1,
            )

    def test_legacy_property_photo_upload_rejects_files_over_two_megabytes(self):
        oversized = SimpleUploadedFile(
            "legacy-big.png",
            b"\x89PNG\r\n\x1a\n" + b"0" * (2 * 1024 * 1024),
            content_type="image/png",
        )
        self.client.force_login(self.owner)
        response = self.client.post(
            f"/api/dashboard/accommodations/{self.accommodation.id}/photos/",
            data={"images": [oversized]},
        )
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("2 MB", response.json()["error"])
        self.assertFalse(
            PropertyImage.objects.filter(accommodation=self.accommodation).exists()
        )

    def test_room_update_changes_label_price_status_and_monthly_pricing(self):
        RentalPricing.objects.create(accommodation=self.accommodation, room=self.room,
                                     period="monthly", price=Decimal("5000"))
        self.client.force_login(self.owner)
        response = self.post_json(
            f"/api/dashboard/accommodations/{self.accommodation.id}/rooms/",
            {"room_id": self.room.id, "label": "Suite A", "price": 7500, "status": "maintenance"},
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.room.refresh_from_db()
        self.assertEqual(self.room.label, "Suite A")
        self.assertEqual(self.room.price, 7500)
        self.assertEqual(self.room.status, "maintenance")
        pricing = RentalPricing.objects.get(accommodation=self.accommodation, room=self.room, period="monthly")
        self.assertEqual(pricing.price, Decimal("7500.00"))

    def test_room_create_and_update_persist_room_type(self):
        self.client.force_login(self.owner)
        created = self.post_json(
            f"/api/dashboard/accommodations/{self.accommodation.id}/rooms/",
            {
                "label": "Room 9",
                "price": 4500,
                "max_occupants": 2,
                "room_type": "shared",
            },
        )
        self.assertEqual(created.status_code, 201, created.content)
        room = Room.objects.get(accommodation=self.accommodation, label="Room 9")
        self.assertEqual(room.room_type, "shared")
        self.assertEqual(created.json()["room"]["room_type"], "shared")

        updated = self.post_json(
            f"/api/dashboard/accommodations/{self.accommodation.id}/rooms/",
            {"room_id": room.id, "room_type": "bunk"},
        )
        self.assertEqual(updated.status_code, 200, updated.content)
        room.refresh_from_db()
        self.assertEqual(room.room_type, "bunk")

        invalid = self.post_json(
            f"/api/dashboard/accommodations/{self.accommodation.id}/rooms/",
            {"room_id": room.id, "room_type": "not-a-room-type"},
        )
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("room type", invalid.json()["error"].lower())

    def test_manage_staff_assigns_initial_permissions_and_rejects_missing_or_duplicate_accounts(self):
        new_staff = User.objects.create_user(
            "newstaff@example.test", "New Staff", "password-123", role="staff"
        )
        self.client.force_login(self.owner)
        missing = self.post_json(
            f"/api/dashboard/accommodations/{self.accommodation.id}/staff/",
            {"email": "missing@example.test", "can_edit_details": True},
        )
        self.assertEqual(missing.status_code, 400)
        self.assertIn("staff account", missing.json()["error"].lower())

        created = self.post_json(
            f"/api/dashboard/accommodations/{self.accommodation.id}/staff/",
            {
                "email": new_staff.email,
                "can_edit_details": True,
                "can_edit_location": False,
                "can_confirm_cash_payments": True,
            },
        )
        self.assertEqual(created.status_code, 201, created.content)

        duplicate = self.post_json(
            f"/api/dashboard/accommodations/{self.accommodation.id}/staff/",
            {"email": new_staff.email, "can_edit_details": True},
        )
        self.assertEqual(duplicate.status_code, 409)
        self.assertIn("already assigned", duplicate.json()["error"].lower())

        listed = self.client.get(f"/api/dashboard/accommodations/{self.accommodation.id}/staff/")
        self.assertEqual(listed.status_code, 200)
        assigned = next(item for item in listed.json()["staff"] if item["email"] == new_staff.email)
        self.assertTrue(assigned["can_edit_details"])
        self.assertFalse(assigned["can_edit_location"])
        self.assertTrue(assigned["can_confirm_cash_payments"])

    def test_booking_can_only_be_cancelled_while_pending(self):
        booking = Booking.objects.create(
            accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today() + timedelta(days=14),
        )
        self.client.force_login(self.owner)
        cancelled = self.post_json(
            "/api/dashboard/requests/",
            {"kind": "booking", "id": booking.id, "status": "cancelled"},
        )
        self.assertEqual(cancelled.status_code, 200, cancelled.content)
        booking.refresh_from_db()
        self.assertEqual(booking.status, "cancelled")
        again = self.post_json(
            "/api/dashboard/requests/",
            {"kind": "booking", "id": booking.id, "status": "approved"},
        )
        self.assertEqual(again.status_code, 409)

    def test_request_payload_includes_room_type_and_request_date(self):
        booking = Booking.objects.create(
            accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today() + timedelta(days=14), guest_count=2,
        )
        self.client.force_login(self.owner)
        response = self.client.get("/api/dashboard/requests/")
        self.assertEqual(response.status_code, 200)
        item = next(row for row in response.json()["bookings"] if row["id"] == booking.id)
        self.assertEqual(item["room_type"], "Room 1")
        self.assertEqual(item["guest_count"], 2)
        self.assertTrue(item["created_at"])
        self.assertEqual(response.json()["status_counts"]["pending"], 1)

    def test_owner_cannot_see_or_change_another_owners_records(self):
        other_owner = User.objects.create_user(
            "other@example.test", "Other Owner", "password-123", role="owner"
        )
        other_property = Accommodation.objects.create(owner=other_owner, name="Other House")
        other_room = Room.objects.create(accommodation=other_property, label="Other Room", price=1000)
        other_booking = Booking.objects.create(
            accommodation=other_property, room=other_room, seeker=self.seeker,
            move_in=date.today() + timedelta(days=7), rental_total_amount=Decimal("1000"),
            status="approved",
        )
        schedule = PaymentSchedule.objects.create(
            booking=other_booking,
            amount_due=Decimal("1000"), due_date=date.today(),
        )
        Payment.objects.create(
            booking=other_booking, schedule=schedule, tenant=self.seeker,
            amount=Decimal("1000"), method="cash", status="paid",
            reference_number="OTHER-OWNER-PAID", paid_at=timezone.now(),
        )
        self.client.force_login(self.owner)
        listings = self.client.get("/api/dashboard/accommodations/").json()["results"]
        self.assertEqual([item["id"] for item in listings], [self.accommodation.id])
        denied = self.post_json(
            f"/api/dashboard/accommodations/{other_property.id}/",
            {"name": "Hijacked"},
        )
        self.assertEqual(denied.status_code, 403)
        self.assertEqual(self.client.delete(
            f"/api/dashboard/accommodations/{other_property.id}/"
        ).status_code, 403)
        requests = self.client.get("/api/dashboard/requests/").json()
        self.assertNotIn(other_booking.id, [item["id"] for item in requests["bookings"]])
        payments = self.client.get("/api/dashboard/payments/").json()
        self.assertNotIn("OTHER-OWNER-PAID", [item["reference_number"] for item in payments["payments"]])

    def test_payment_dashboard_reports_monthly_revenue_and_balances(self):
        booking = Booking.objects.create(
            accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today(), rental_total_amount=Decimal("500"), status="approved",
        )
        schedule = PaymentSchedule.objects.create(
            booking=booking, amount_due=Decimal("500"), due_date=date.today(),
        )
        Payment.objects.create(
            booking=booking, schedule=schedule, tenant=self.seeker, amount=Decimal("500"),
            method="cash", status="paid", reference_number="PAID-MONTH-1", paid_at=timezone.now(),
        )
        self.client.force_login(self.owner)
        response = self.client.get("/api/dashboard/payments/")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["totals"]["collected"], "500.00")
        self.assertEqual(data["totals"]["monthly_revenue"], "500.00")
        self.assertEqual(data["counts"]["paid"], 1)
        row = next(item for item in data["payments"] if item["reference_number"] == "PAID-MONTH-1")
        self.assertEqual(row["amount_due"], "500.00")
        self.assertEqual(row["amount_paid"], "500.00")
        self.assertEqual(row["balance"], "0.00")
        self.assertEqual(row["due_date"], date.today().isoformat())
        self.assertFalse(row["can_confirm"])

    def test_monthly_booking_has_no_separate_minimum_duration(self):
        self.room.price = 3000
        self.room.save(update_fields=["price"])
        self.client.force_login(self.seeker)
        response = self.post_json(f"/api/properties/{self.accommodation.id}/bookings/", {
            "move_in": (date.today()+timedelta(days=10)).isoformat(), "room_id": self.room.id,
            "rental_period": "weekly", "rental_duration": 1,
        })
        self.assertEqual(response.status_code, 201)
        booking = Booking.objects.get(pk=response.json()["id"])
        self.assertEqual(booking.rental_period, "monthly")
        self.assertEqual(booking.rental_duration, 1)

    def test_only_completed_booking_can_create_one_verified_review(self):
        booking = Booking.objects.create(accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today()-timedelta(days=45), rental_end=date.today()-timedelta(days=15),
            rental_total_amount=Decimal("15000"), status="approved")
        self.client.force_login(self.seeker)
        path = f"/api/properties/{self.accommodation.id}/reviews/submit/"
        body = {"booking_id": booking.id, "rating": 9, "review_text": "The room was clean and quiet.", "language": "English", "facilities_rating": 8}
        response = self.post_json(path, body)
        self.assertEqual(response.status_code, 201, response.content)
        self.assertTrue(response.json()["verified_booking"])
        duplicate = self.post_json(path, body)
        self.assertEqual(duplicate.status_code, 409)
        summary = self.client.get(f"/api/properties/{self.accommodation.id}/reviews/summary/").json()
        self.assertEqual(summary["rating"], 9.0)
        self.assertEqual(summary["verified"], 1)
        self.assertFalse(summary["summary"]["available"])

    def test_cash_payment_requires_owner_or_explicit_staff_permission(self):
        booking = Booking.objects.create(accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today(), rental_end=date.today()+timedelta(days=1), rental_total_amount=Decimal("500"), status="approved")
        schedule = PaymentSchedule.objects.create(booking=booking, amount_due=Decimal("500"), due_date=date.today())
        payment = Payment.objects.create(booking=booking, schedule=schedule, tenant=self.seeker, amount=schedule.amount_due,
            method="cash", reference_number="CASH-TEST-1", idempotency_key="test-cash-1")
        self.client.force_login(self.staff)
        denied = self.post_json(f"/api/payments/{payment.id}/cash-confirm/", {})
        self.assertEqual(denied.status_code, 403)
        assignment = StaffAssignment.objects.get(staff=self.staff, accommodation=self.accommodation)
        StaffPermission.objects.create(assignment=assignment, code="confirm_cash_payments")
        accepted = self.post_json(f"/api/payments/{payment.id}/cash-confirm/", {
            "amount_received": "500.00",
            "payment_date": date.today().isoformat(),
        })
        self.assertEqual(accepted.status_code, 200, accepted.content)
        payment.refresh_from_db()
        schedule.refresh_from_db()
        self.assertEqual(payment.status, "paid")
        self.assertEqual(schedule.status, "paid")
        self.assertEqual(payment.verified_by_id, self.staff.id)
        self.assertTrue(PaymentReceipt.objects.filter(payment=payment).exists())

    def test_move_in_payment_becomes_overdue_only_after_its_due_date(self):
        booking = Booking.objects.create(
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.seeker,
            move_in=date(2026, 12, 4),
            rental_end=date(2027, 12, 4),
            rental_total_amount=Decimal("500"),
            status="approved",
        )
        self.room.status = "occupied"
        self.room.save(update_fields=["status"])
        schedule = PaymentSchedule.objects.create(
            booking=booking,
            amount_due=Decimal("500"),
            due_date=date(2026, 12, 3),
        )
        self.client.force_login(self.seeker)

        expectations = (
            (date(2026, 12, 2), "unpaid", "pending"),
            (date(2026, 12, 3), "due", "pending"),
            (date(2026, 12, 4), "overdue", "overdue"),
        )
        for today, payment_status, schedule_status in expectations:
            with patch("django.utils.timezone.localdate", return_value=today):
                response = self.client.get("/api/payments/")
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["bookings"][0]["payment_status"], payment_status)
            schedule.refresh_from_db()
            self.assertEqual(schedule.status, schedule_status)

        self.assertEqual(response.json()["bookings"][0]["can_pay"], True)
        booking.refresh_from_db()
        self.room.refresh_from_db()
        self.assertEqual(booking.status, "approved")
        self.assertEqual(self.room.status, "occupied")

    def test_unpaid_booking_cancels_after_one_day_grace_and_releases_room(self):
        move_in = date(2026, 12, 4)
        booking = Booking.objects.create(
            accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=move_in, rental_end=move_in + timedelta(days=30),
            rental_total_amount=Decimal("500"), status="approved",
        )
        self.room.status = "occupied"
        self.room.save(update_fields=["status"])
        PaymentSchedule.objects.create(booking=booking, amount_due=Decimal("500"), due_date=move_in - timedelta(days=1))
        with patch("django.utils.timezone.localdate", return_value=move_in + timedelta(days=1)):
            self.client.force_login(self.seeker)
            within_grace = self.client.get("/api/payments/")
            row = next(item for item in within_grace.json()["bookings"] if item["id"] == booking.id)
            self.assertEqual(row["auto_cancel_deadline"], (move_in + timedelta(days=1)).isoformat())
            self.assertFalse(row["auto_cancelled_unpaid"])
            booking.refresh_from_db()
            self.assertEqual(booking.status, "approved")
        with patch("django.utils.timezone.localdate", return_value=move_in + timedelta(days=2)):
            response = self.client.get("/api/payments/")
        row = next(item for item in response.json()["bookings"] if item["id"] == booking.id)
        booking.refresh_from_db()
        self.room.refresh_from_db()
        self.assertEqual(booking.status, "cancelled")
        self.assertEqual(booking.cancellation_reason, "unpaid_post_move_in")
        self.assertEqual(self.room.status, "available")
        self.assertTrue(row["auto_cancelled_unpaid"])
        self.assertEqual(row["payment_status"], "cancelled_unpaid")

    def test_overdue_cash_settlement_updates_balances_and_audit_trail(self):
        today = date(2026, 12, 5)
        payment_date = date(2026, 12, 4)
        booking = Booking.objects.create(
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.seeker,
            move_in=date(2026, 12, 4),
            rental_end=date(2027, 12, 4),
            rental_total_amount=Decimal("500"),
            status="approved",
        )
        self.room.status = "occupied"
        self.room.save(update_fields=["status"])
        schedule = PaymentSchedule.objects.create(
            booking=booking,
            amount_due=Decimal("500"),
            due_date=date(2026, 12, 3),
        )

        with patch("django.utils.timezone.localdate", return_value=today):
            self.client.force_login(self.seeker)
            created = self.post_json(f"/api/payments/bookings/{booking.id}/cash/", {})
            self.assertEqual(created.status_code, 201, created.content)
            payment = Payment.objects.get(schedule=schedule)
            self.assertEqual(payment.status, "pending")
            self.assertFalse(PaymentReceipt.objects.filter(payment=payment).exists())

            self.client.force_login(self.seeker)
            seeker_data = self.client.get("/api/payments/").json()
            self.assertEqual(seeker_data["bookings"][0]["payment_status"], "overdue")
            self.assertEqual(seeker_data["payments"][0]["due_status"], "overdue")
            self.assertEqual(seeker_data["payments"][0]["balance"], "500.00")

            self.client.force_login(self.owner)
            team_response = self.client.get("/api/dashboard/payments/")
            self.assertEqual(team_response.status_code, 200)
            team_data = team_response.json()
            self.assertEqual(team_data["totals"]["overdue_amount"], "500.00")
            self.assertEqual(len(team_data["overdue_schedules"]), 1)

            missing_details = self.post_json(f"/api/payments/{payment.id}/cash-confirm/", {})
            self.assertEqual(missing_details.status_code, 400)
            partial = self.post_json(f"/api/payments/{payment.id}/cash-confirm/", {
                "amount_received": "499.00",
                "payment_date": payment_date.isoformat(),
            })
            self.assertEqual(partial.status_code, 409)
            payment.refresh_from_db()
            self.assertEqual(payment.status, "pending")

            confirmed = self.post_json(f"/api/payments/{payment.id}/cash-confirm/", {
                "amount_received": "500.00",
                "payment_date": payment_date.isoformat(),
            })
            self.assertEqual(confirmed.status_code, 200, confirmed.content)
            payment.refresh_from_db()
            schedule.refresh_from_db()
            booking.refresh_from_db()
            self.room.refresh_from_db()
            self.assertEqual(payment.status, "paid")
            self.assertEqual(payment.amount, Decimal("500.00"))
            self.assertEqual(payment.verified_by_id, self.owner.id)
            self.assertEqual(timezone.localtime(payment.paid_at).date(), payment_date)
            self.assertEqual(schedule.status, "paid")
            self.assertEqual(schedule.paid_at, payment.paid_at)
            self.assertEqual(booking.status, "approved")
            self.assertEqual(self.room.status, "occupied")
            self.assertEqual(PaymentReceipt.objects.filter(payment=payment).count(), 1)

            repeated = self.post_json(f"/api/payments/{payment.id}/cash-confirm/", {
                "amount_received": "500.00",
                "payment_date": payment_date.isoformat(),
            })
            self.assertEqual(repeated.status_code, 200, repeated.content)
            self.assertEqual(PaymentReceipt.objects.filter(payment=payment).count(), 1)

            self.client.force_login(self.seeker)
            seeker_data = self.client.get("/api/payments/").json()
            self.assertEqual(seeker_data["bookings"][0]["payment_status"], "paid")
            self.assertFalse(seeker_data["bookings"][0]["can_pay"])
            self.assertEqual(seeker_data["payments"][0]["status"], "paid")
            self.assertEqual(seeker_data["payments"][0]["due_status"], "paid")
            self.assertEqual(seeker_data["payments"][0]["balance"], "0.00")
            self.assertEqual(seeker_data["payments"][0]["paid_date"], payment_date.isoformat())
            self.assertEqual(seeker_data["payments"][0]["verified_by"], self.owner.name)

            self.client.force_login(self.owner)
            team_data = self.client.get("/api/dashboard/payments/").json()
            self.assertEqual(Decimal(team_data["totals"]["overdue_amount"]), Decimal("0"))
            self.assertEqual(team_data["totals"]["overdue"], 0)
            self.assertEqual(team_data["counts"]["overdue"], 0)
            self.assertEqual(team_data["counts"]["paid"], 1)
            self.assertEqual(Decimal(team_data["totals"]["collected"]), Decimal("500.00"))
            self.assertEqual(team_data["overdue_schedules"], [])

    def _maya_webhook_request(self, payload, private_key, nonce="test-nonce"):
        from core.feature_views import _maya_flatten
        message = ("&".join(sorted(_maya_flatten(payload))) + f"&nonce={nonce}").encode()
        signature = private_key.sign(message, padding.PKCS1v15(), hashes.SHA256()).hex()
        timestamp = str(int(time.time() * 1000))
        headers = {"HTTP_X_MAYA_WEBHOOK_SIGNATURE": f"nonce={nonce},v1={signature}",
                   "HTTP_X_MAYA_WEBHOOK_TIMESTAMP": timestamp}
        return self.client.post("/api/webhooks/maya/", data=json.dumps(payload),
                                content_type="application/json", **headers)

    @patch.dict(os.environ, {"MAYA_MODE": "sandbox"})
    @patch("core.feature_views.requests.get")
    def test_maya_verified_webhook_updates_payment_once(self, get):
        booking = Booking.objects.create(accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today(), rental_end=date.today()+timedelta(days=1), rental_total_amount=Decimal("500"), status="approved")
        schedule = PaymentSchedule.objects.create(booking=booking, amount_due=Decimal("500"), due_date=date.today())
        payment = Payment.objects.create(booking=booking, schedule=schedule, tenant=self.seeker, amount=Decimal("500"),
            method="maya", status="pending", reference_number="ONLINE-TEST-1", idempotency_key="test-maya-1", maya_payment_id="maya_pay_1")
        provider_payment = {"id": "maya_pay_1", "status": "PAYMENT_SUCCESS", "isPaid": True,
                            "amount": 500, "currency": "PHP", "requestReferenceNumber": payment.reference_number}
        get.return_value = SimpleNamespace(json=lambda: provider_payment, raise_for_status=lambda: None)
        private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public_key = private_key.public_key().public_bytes(serialization.Encoding.PEM,
            serialization.PublicFormat.SubjectPublicKeyInfo).decode()
        payload = dict(provider_payment)
        with patch.dict(os.environ, {"MAYA_WEBHOOK_PUBLIC_KEY_1": public_key, "MAYA_SECRET_KEY": "sandbox-secret"}):
            first = self._maya_webhook_request(payload, private_key)
            self.assertEqual(first.status_code, 200, first.content)
            duplicate = self._maya_webhook_request(payload, private_key, nonce="retry-nonce")
        self.assertEqual(duplicate.status_code, 200)
        payment.refresh_from_db()
        schedule.refresh_from_db()
        self.assertEqual(payment.status, "paid")
        self.assertEqual(schedule.status, "paid")
        self.assertEqual(PaymentReceipt.objects.filter(payment=payment).count(), 1)
        self.assertEqual(get.call_count, 0)
        event = PaymentWebhookEvent.objects.get(event_id="maya:maya_pay_1:PAYMENT_SUCCESS")
        self.assertEqual(event.processing_status, "processed")

    def test_maya_webhook_records_failure_expiry_and_cancellation(self):
        private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public_key = private_key.public_key().public_bytes(
            serialization.Encoding.PEM,
            serialization.PublicFormat.SubjectPublicKeyInfo,
        ).decode()
        statuses = {
            "PAYMENT_FAILED": "failed",
            "PAYMENT_EXPIRED": "expired",
            "PAYMENT_CANCELLED": "cancelled",
        }

        with patch.dict(os.environ, {"MAYA_WEBHOOK_PUBLIC_KEY_1": public_key}):
            for provider_status, expected_status in statuses.items():
                with self.subTest(provider_status=provider_status):
                    booking = Booking.objects.create(
                        accommodation=self.accommodation,
                        room=self.room,
                        seeker=self.seeker,
                        move_in=date.today(),
                        rental_end=date.today() + timedelta(days=1),
                        rental_total_amount=Decimal("500"),
                        status="approved",
                    )
                    schedule = PaymentSchedule.objects.create(
                        booking=booking,
                        amount_due=Decimal("500"),
                        due_date=date.today(),
                    )
                    payment_id = f"maya-{provider_status.lower()}"
                    payment = Payment.objects.create(
                        booking=booking,
                        schedule=schedule,
                        tenant=self.seeker,
                        amount=Decimal("500"),
                        method="maya",
                        status="pending",
                        reference_number=f"REF-{provider_status}",
                        idempotency_key=f"IDEM-{provider_status}",
                        maya_payment_id=payment_id,
                    )
                    payload = {
                        "id": payment_id,
                        "paymentStatus": provider_status,
                        "isPaid": False,
                        "amount": "500.00",
                        "currency": "PHP",
                        "requestReferenceNumber": payment.reference_number,
                    }

                    response = self._maya_webhook_request(payload, private_key, provider_status)

                    self.assertEqual(response.status_code, 200, response.content)
                    payment.refresh_from_db()
                    self.assertEqual(payment.status, expected_status)
                    self.assertEqual(
                        PaymentWebhookEvent.objects.get(
                            event_id=f"maya:{payment_id}:{provider_status}"
                        ).processing_status,
                        "processed",
                    )

    def test_maya_webhook_acknowledges_but_does_not_apply_amount_mismatch(self):
        private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public_key = private_key.public_key().public_bytes(
            serialization.Encoding.PEM,
            serialization.PublicFormat.SubjectPublicKeyInfo,
        ).decode()
        booking = Booking.objects.create(
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.seeker,
            move_in=date.today(),
            rental_end=date.today() + timedelta(days=1),
            rental_total_amount=Decimal("500"),
            status="approved",
        )
        schedule = PaymentSchedule.objects.create(
            booking=booking,
            amount_due=Decimal("500"),
            due_date=date.today(),
        )
        payment = Payment.objects.create(
            booking=booking,
            schedule=schedule,
            tenant=self.seeker,
            amount=Decimal("500"),
            method="maya",
            status="pending",
            reference_number="WEBHOOK-AMOUNT-MISMATCH",
            idempotency_key="webhook-amount-mismatch",
            maya_payment_id="maya-amount-mismatch",
        )
        payload = {
            "id": payment.maya_payment_id,
            "paymentStatus": "PAYMENT_SUCCESS",
            "isPaid": True,
            "amount": "501.00",
            "currency": "PHP",
            "requestReferenceNumber": payment.reference_number,
        }

        with patch.dict(os.environ, {"MAYA_WEBHOOK_PUBLIC_KEY_1": public_key}):
            response = self._maya_webhook_request(payload, private_key)

        self.assertEqual(response.status_code, 200, response.content)
        payment.refresh_from_db()
        self.assertEqual(payment.status, "pending")
        self.assertEqual(
            PaymentWebhookEvent.objects.get(
                event_id="maya:maya-amount-mismatch:PAYMENT_SUCCESS"
            ).processing_status,
            "failed",
        )

    @patch.dict(os.environ, {"MAYA_MODE": "sandbox", "MAYA_SECRET_KEY": "sandbox-secret"})
    @patch("core.feature_views.requests.get")
    def test_return_from_maya_reconciles_payment_from_verified_status_api(self, get):
        booking = Booking.objects.create(accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today(), rental_end=date.today()+timedelta(days=1), rental_total_amount=Decimal("500"), status="approved")
        schedule = PaymentSchedule.objects.create(booking=booking, amount_due=Decimal("500"), due_date=date.today())
        payment = Payment.objects.create(booking=booking, schedule=schedule, tenant=self.seeker, amount=Decimal("500"),
            method="maya", status="pending", reference_number="MAYA-RETURN-TEST", idempotency_key="maya-return-test",
            maya_payment_id="maya_return_1")
        get.return_value = SimpleNamespace(
            json=lambda: {"id": "maya_return_1", "paymentStatus": "PAYMENT_SUCCESS", "isPaid": True,
                          "amount": 500, "currency": "PHP", "requestReferenceNumber": payment.reference_number},
            raise_for_status=lambda: None,
        )
        self.client.force_login(self.seeker)
        response = self.client.get("/api/payments/?refresh_maya=1")
        self.assertEqual(response.status_code, 200, response.content)
        payment.refresh_from_db()
        schedule.refresh_from_db()
        self.assertEqual(payment.status, "paid")
        self.assertEqual(schedule.status, "paid")
        self.assertTrue(PaymentReceipt.objects.filter(payment=payment).exists())

    @patch.dict(os.environ, {"MAYA_MODE": "sandbox", "MAYA_SECRET_KEY": "invalid-secret"})
    @patch("core.feature_views.requests.get")
    def test_maya_status_lookup_auth_failure_keeps_payment_unpaid(self, get):
        booking = Booking.objects.create(accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today(), rental_end=date.today()+timedelta(days=1), rental_total_amount=Decimal("500"), status="approved")
        schedule = PaymentSchedule.objects.create(booking=booking, amount_due=Decimal("500"), due_date=date.today())
        payment = Payment.objects.create(booking=booking, schedule=schedule, tenant=self.seeker, amount=Decimal("500"),
            method="maya", status="pending", reference_number="MAYA-401-TEST", idempotency_key="maya-401-test",
            maya_payment_id="maya_return_401")
        failed_response = SimpleNamespace(status_code=401)
        get.return_value = SimpleNamespace(raise_for_status=lambda: (_ for _ in ()).throw(
            requests.HTTPError("unauthorized", response=failed_response)))
        self.client.force_login(self.seeker)
        response = self.client.get("/api/payments/?refresh_maya=1")
        self.assertEqual(response.status_code, 200)
        payment.refresh_from_db()
        schedule.refresh_from_db()
        self.assertEqual(payment.status, "pending")
        self.assertEqual(schedule.status, "pending")
        self.assertFalse(PaymentReceipt.objects.filter(payment=payment).exists())

    @patch.dict(os.environ, {"MAYA_MODE": "sandbox"})
    def test_maya_webhook_rejects_invalid_signature_and_cash_flow_remains_pending(self):
        booking = Booking.objects.create(accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today(), rental_end=date.today()+timedelta(days=1), rental_total_amount=Decimal("500"), status="approved")
        schedule = PaymentSchedule.objects.create(booking=booking, amount_due=Decimal("500"), due_date=date.today())
        payment = Payment.objects.create(booking=booking, schedule=schedule, tenant=self.seeker, amount=Decimal("500"),
            method="cash", status="pending", reference_number="CASH-MAYA-TEST", idempotency_key="cash-maya-test")
        self.client.force_login(self.seeker)
        bad = self.client.post("/api/webhooks/maya/", data=json.dumps({"id": "fake", "status": "PAYMENT_SUCCESS"}),
            content_type="application/json", HTTP_X_MAYA_WEBHOOK_SIGNATURE="nonce=n,v1=00",
            HTTP_X_MAYA_WEBHOOK_TIMESTAMP=str(int(time.time() * 1000)))
        self.assertEqual(bad.status_code, 400)
        payment.refresh_from_db()
        self.assertEqual(payment.status, "pending")
        cash_response = self.post_json(f"/api/payments/{payment.id}/cash-confirm/", {})
        self.assertEqual(cash_response.status_code, 403)
        self.assertEqual(payment.status, "pending")

    def test_owner_cannot_confirm_maya_payment_as_cash(self):
        booking = Booking.objects.create(accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today(), rental_end=date.today()+timedelta(days=1), rental_total_amount=Decimal("500"), status="approved")
        schedule = PaymentSchedule.objects.create(booking=booking, amount_due=Decimal("500"), due_date=date.today())
        payment = Payment.objects.create(booking=booking, schedule=schedule, tenant=self.seeker, amount=Decimal("500"),
            method="maya", reference_number="MAYA-CASH-GUARD", idempotency_key="maya-cash-guard")
        self.client.force_login(self.owner)
        response = self.post_json(f"/api/payments/{payment.id}/cash-confirm/", {})
        self.assertEqual(response.status_code, 404)
        payment.refresh_from_db()
        self.assertEqual(payment.status, "pending")

    @patch.dict(os.environ, {"XENDIT_MODE": "test", "XENDIT_SECRET_KEY": "test-secret",
                             "XENDIT_RETURN_BASE_URL": "https://app.example.test"})
    @patch("core.feature_views.requests.post")
    def test_xendit_checkout_uses_server_amount_and_returns_payment_link(self, post):
        booking = Booking.objects.create(accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today(), rental_end=date.today()+timedelta(days=7), rental_total_amount=Decimal("1250.50"), status="approved")
        schedule = PaymentSchedule.objects.create(booking=booking, amount_due=Decimal("1250.50"), due_date=date.today())
        post.return_value = SimpleNamespace(
            json=lambda: {"payment_session_id": "ps-123456789012345678901234",
                          "payment_link_url": "https://checkout-staging.xendit.co/sessions/test",
                          "expires_at": (timezone.now()+timedelta(minutes=30)).isoformat()},
            raise_for_status=lambda: None,
        )
        self.client.force_login(self.seeker)
        response = self.post_json(f"/api/payments/bookings/{booking.id}/xendit/", {"amount": "0.01"})
        self.assertEqual(response.status_code, 201, response.content)
        payment = Payment.objects.get(schedule=schedule)
        self.assertEqual(payment.method, "xendit")
        self.assertEqual(payment.amount, Decimal("1250.50"))
        self.assertEqual(payment.xendit_session_id, "ps-123456789012345678901234")
        self.assertEqual(response.json()["checkout_url"], "https://checkout-staging.xendit.co/sessions/test")
        self.assertEqual(post.call_args.args[0], "https://api.xendit.co/sessions")
        self.assertEqual(post.call_args.kwargs["auth"], ("test-secret", ""))
        body = post.call_args.kwargs["json"]
        self.assertEqual(body["amount"], 1250.5)
        self.assertEqual(body["currency"], "PHP")
        self.assertEqual(body["country"], "PH")
        self.assertEqual(body["mode"], "PAYMENT_LINK")
        self.assertEqual(body["reference_id"], payment.reference_number)
        self.assertEqual(body["metadata"], {
            "staybnb_payment_id": str(payment.pk),
            "booking_id": str(booking.pk),
        })
        self.assertEqual(body["success_return_url"], "https://app.example.test/api/payments/xendit/return/")
        self.assertEqual(body["cancel_return_url"], "https://app.example.test/api/payments/xendit/return/")

    @patch.dict(os.environ, {"APP_BASE_URL": "http://localhost:5173"})
    def test_xendit_return_redirects_to_rental_payments_sidebar_tab(self):
        response = self.client.get("/api/payments/xendit/return/")
        self.assertEqual(response.status_code, 302)
        self.assertEqual(
            response["Location"],
            "http://localhost:5173/my-staybnb?tab=payments&payment=return",
        )

    @patch.dict(os.environ, {"XENDIT_MODE": "test", "XENDIT_SECRET_KEY": "test-secret"})
    @patch("core.feature_views.requests.post")
    def test_xendit_checkout_failure_leaves_payment_failed_without_exposing_key(self, post):
        booking = Booking.objects.create(accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today(), rental_end=date.today()+timedelta(days=7), rental_total_amount=Decimal("500"), status="approved")
        schedule = PaymentSchedule.objects.create(booking=booking, amount_due=Decimal("500"), due_date=date.today())
        failure = SimpleNamespace(status_code=401, raise_for_status=lambda: (_ for _ in ()).throw(
            requests.HTTPError("unauthorized", response=SimpleNamespace(status_code=401))))
        post.return_value = failure
        self.client.force_login(self.seeker)
        response = self.post_json(f"/api/payments/bookings/{booking.id}/xendit/", {})
        self.assertEqual(response.status_code, 502)
        self.assertEqual(Payment.objects.get(schedule=schedule).status, "failed")
        self.assertNotIn("test-secret", response.content.decode())

    @patch.dict(os.environ, {"XENDIT_MODE": "test", "XENDIT_SECRET_KEY": "test-secret"})
    @patch("core.feature_views.requests.post")
    def test_xendit_checkout_logs_validation_code_and_paths_without_provider_message(self, post):
        booking = Booking.objects.create(accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today(), rental_end=date.today()+timedelta(days=7), rental_total_amount=Decimal("500"), status="approved")
        PaymentSchedule.objects.create(booking=booking, amount_due=Decimal("500"), due_date=date.today())
        provider_response = SimpleNamespace(
            status_code=400,
            json=lambda: {
                "error_code": "API_VALIDATION_ERROR",
                "message": "Sensitive provider response detail must not be logged",
                "errors": [{"path": "/body/session_type", "message": "also do not log this"}],
            },
        )
        def raise_bad_request():
            raise requests.HTTPError("bad request", response=provider_response)
        post.return_value = SimpleNamespace(raise_for_status=raise_bad_request)
        self.client.force_login(self.seeker)
        with self.assertLogs("core.feature_views", level="WARNING") as captured:
            response = self.post_json(f"/api/payments/bookings/{booking.id}/xendit/", {})
        self.assertEqual(response.status_code, 502)
        log_output = "\n".join(captured.output)
        self.assertIn("status=400", log_output)
        self.assertIn("error_code=API_VALIDATION_ERROR", log_output)
        self.assertIn("validation_paths=/body/session_type", log_output)
        self.assertNotIn("Sensitive provider response detail", log_output)
        self.assertNotIn("also do not log", log_output)

    @patch.dict(os.environ, {"XENDIT_MODE": "test", "XENDIT_SECRET_KEY": "test-secret",
                             "XENDIT_WEBHOOK_TOKEN": "callback-token"})
    @patch("core.feature_views.requests.request")
    def test_xendit_verified_completed_webhook_marks_paid_idempotently(self, request):
        booking = Booking.objects.create(accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today(), rental_end=date.today()+timedelta(days=1), rental_total_amount=Decimal("500"), status="approved")
        schedule = PaymentSchedule.objects.create(booking=booking, amount_due=Decimal("500"), due_date=date.today())
        payment = Payment.objects.create(booking=booking, schedule=schedule, tenant=self.seeker, amount=Decimal("500"),
            method="xendit", status="pending", reference_number="XENDIT-WEBHOOK-1", idempotency_key="xendit-hook-test",
            xendit_session_id="ps-123456789012345678901234")
        session = {"payment_session_id": payment.xendit_session_id, "reference_id": payment.reference_number,
                   "amount": 500, "currency": "PHP", "country": "PH", "status": "COMPLETED", "payment_id": "py-123456789012345678901234567890123456"}
        provider_payment = {"payment_id": session["payment_id"], "reference_id": payment.reference_number,
                            "currency": "PHP", "request_amount": 500, "status": "SUCCEEDED"}
        request.side_effect = [
            SimpleNamespace(json=lambda: session, raise_for_status=lambda: None),
            SimpleNamespace(json=lambda: provider_payment, raise_for_status=lambda: None),
        ]
        payload = {"event": "payment_session.completed", "data": {"payment_session_id": payment.xendit_session_id}}
        first = self.client.post("/api/webhooks/xendit/", data=json.dumps(payload), content_type="application/json",
                                 HTTP_X_CALLBACK_TOKEN="callback-token")
        duplicate = self.client.post("/api/webhooks/xendit/", data=json.dumps(payload), content_type="application/json",
                                     HTTP_X_CALLBACK_TOKEN="callback-token")
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(duplicate.status_code, 200, duplicate.content)
        payment.refresh_from_db()
        schedule.refresh_from_db()
        self.assertEqual(payment.status, "paid")
        self.assertEqual(payment.xendit_payment_id, session["payment_id"])
        self.assertEqual(schedule.status, "paid")
        self.assertEqual(PaymentReceipt.objects.filter(payment=payment).count(), 1)
        self.assertEqual(request.call_count, 2)

    @patch.dict(os.environ, {"XENDIT_WEBHOOK_TOKEN": "callback-token"})
    @patch("core.feature_views.requests.request")
    def test_xendit_dashboard_example_payload_id_is_acknowledged_without_payment_mutation(self, request):
        # The Dashboard's generic example uses data.id and may describe a
        # non-PH/non-PHP SAVE session that does not belong to Staybnb.
        payload = {
            "event": "payment_session.completed",
            "data": {
                "id": "ps-579c8d61f23fa4ca35e52da4",
                "amount": 100000,
                "country": "ID",
                "currency": "IDR",
                "session_type": "SAVE",
                "status": "COMPLETED",
            },
        }
        response = self.client.post(
            "/api/webhooks/xendit/",
            data=json.dumps(payload),
            content_type="application/json",
            HTTP_X_CALLBACK_TOKEN="callback-token",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(response.json().get("ignored"))
        self.assertEqual(Payment.objects.count(), 0)
        request.assert_not_called()

    @patch.dict(os.environ, {"XENDIT_WEBHOOK_TOKEN": "expected-token"})
    def test_xendit_webhook_rejects_invalid_token_without_changing_payment(self):
        payload = {"event": "payment_session.completed", "data": {"payment_session_id": "ps-123"}}
        response = self.client.post("/api/webhooks/xendit/", data=json.dumps(payload), content_type="application/json",
                                    HTTP_X_CALLBACK_TOKEN="incorrect-token")
        self.assertEqual(response.status_code, 401)

    def test_cash_payment_still_starts_pending_and_authorized_owner_can_confirm(self):
        booking = Booking.objects.create(accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today(), rental_end=date.today()+timedelta(days=1), rental_total_amount=Decimal("500"), status="approved")
        schedule = PaymentSchedule.objects.create(booking=booking, amount_due=Decimal("500"), due_date=date.today())
        self.client.force_login(self.seeker)
        created = self.post_json(f"/api/payments/bookings/{booking.id}/cash/", {})
        self.assertEqual(created.status_code, 201, created.content)
        payment = Payment.objects.get(schedule=schedule)
        self.assertEqual(payment.status, "pending")
        self.client.force_login(self.owner)
        confirmed = self.post_json(f"/api/payments/{payment.id}/cash-confirm/", {
            "amount_received": "500.00",
            "payment_date": date.today().isoformat(),
        })
        self.assertEqual(confirmed.status_code, 200, confirmed.content)
        payment.refresh_from_db()
        self.assertEqual(payment.status, "paid")

    def test_staff_cannot_confirm_for_unassigned_property(self):
        other = Accommodation.objects.create(owner=self.owner, name="Other House")
        booking = Booking.objects.create(accommodation=other, seeker=self.seeker, move_in=date.today(),
            rental_end=date.today()+timedelta(days=1), rental_total_amount=Decimal("100"), status="approved")
        schedule = PaymentSchedule.objects.create(booking=booking, amount_due=Decimal("100"), due_date=date.today())
        payment = Payment.objects.create(booking=booking, schedule=schedule, tenant=self.seeker, amount=Decimal("100"),
            method="cash", reference_number="CASH-TEST-2", idempotency_key="test-cash-2")
        self.client.force_login(self.staff)
        response = self.post_json(f"/api/payments/{payment.id}/cash-confirm/", {})
        self.assertEqual(response.status_code, 403)

class AccommodationApprovalTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            "approval-owner@example.test", "Approval Owner", "password-123", role="owner"
        )
        self.admin = User.objects.create_user(
            "approval-admin@example.test", "Approval Admin", "password-123", role="admin"
        )
        self.seeker = User.objects.create_user(
            "approval-seeker@example.test", "Approval Seeker", "password-123", role="seeker"
        )
        self.property = Accommodation.objects.create(
            owner=self.owner,
            name="Pending Stay",
            city="Minglanilla",
            address="Tulay",
            price=4500,
            lat=10.26,
            lng=123.79,
        )

    def post_json(self, path, body):
        return self.client.post(
            path, data=json.dumps(body), content_type="application/json"
        )

    def patch_json(self, path, body):
        return self.client.patch(
            path, data=json.dumps(body), content_type="application/json"
        )

    def test_admin_dashboard_excludes_requests_and_cannot_access_team_actions(self):
        booking = Booking.objects.create(
            accommodation=self.property,
            seeker=self.seeker,
            move_in=date.today(),
            rental_end=date.today() + timedelta(days=1),
            rental_total_amount=Decimal("500"),
            status="approved",
        )
        schedule = PaymentSchedule.objects.create(
            booking=booking,
            amount_due=Decimal("500"),
            due_date=date.today(),
        )
        payment = Payment.objects.create(
            booking=booking,
            schedule=schedule,
            tenant=self.seeker,
            amount=Decimal("500"),
            method="cash",
            reference_number="ADMIN-CASH-TEST",
            idempotency_key="admin-cash-test",
        )

        self.client.force_login(self.admin)
        dashboard = self.client.get("/api/dashboard/")
        self.assertEqual(dashboard.status_code, 200)
        for key in ("booking_requests", "inquiries", "pending_bookings", "new_inquiries"):
            self.assertNotIn(key, dashboard.json())

        self.assertEqual(self.client.get("/api/dashboard/requests/").status_code, 403)
        self.assertEqual(
            self.post_json(
                "/api/dashboard/requests/",
                {"kind": "booking", "id": booking.id, "status": "approved"},
            ).status_code,
            403,
        )
        self.assertEqual(self.client.get("/api/dashboard/payments/").status_code, 403)
        self.assertEqual(
            self.post_json(
                f"/api/payments/{payment.id}/cash-confirm/",
                {
                    "amount_received": "500",
                    "payment_date": date.today().isoformat(),
                },
            ).status_code,
            403,
        )
        payment.refresh_from_db()
        self.assertEqual(payment.status, "pending")

    def test_pending_and_rejected_properties_are_hidden_from_public_apis(self):
        public_paths = (
            f"/api/properties/{self.property.id}/",
            f"/api/properties/{self.property.id}/images/",
            f"/api/properties/{self.property.id}/reviews/",
            f"/api/properties/{self.property.id}/reviews/summary/",
            f"/api/properties/{self.property.id}/pricing/",
        )
        home = self.client.get("/api/home/").json()
        properties = self.client.get("/api/properties/").json()
        self.assertNotIn(self.property.id, [item["id"] for item in home["featured"]])
        self.assertNotIn(self.property.id, [item["id"] for item in home["markers"]])
        self.assertNotIn(self.property.type, home["categories"])
        self.assertNotIn(self.property.id, [item["id"] for item in properties["results"]])
        for path in public_paths:
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path).status_code, 404)
        self.client.force_login(self.seeker)
        self.assertEqual(
            self.client.get(
                f"/api/properties/{self.property.id}/reviews/eligible/"
            ).status_code,
            404,
        )

        self.client.force_login(self.owner)
        dashboard = self.client.get("/api/dashboard/").json()
        property_row = next(
            item for item in dashboard["accommodations"] if item["id"] == self.property.id
        )
        self.assertEqual(property_row["approval_status"], "pending")
        self.assertEqual(
            self.client.get(f"/api/properties/{self.property.id}/").status_code, 200
        )

        self.client.force_login(self.admin)
        rejected = self.patch_json(
            f"/api/dashboard/accommodations/{self.property.id}/moderation/",
            {"approval_status": "rejected", "rejection_reason": "Add clearer room photos."},
        )
        self.assertEqual(rejected.status_code, 200, rejected.content)
        self.client.force_login(self.owner)
        owner_property = self.client.get("/api/dashboard/").json()["accommodations"][0]
        self.assertEqual(owner_property["approval_status"], "rejected")
        self.assertEqual(owner_property["rejection_reason"], "Add clearer room photos.")
        self.assertEqual(
            self.client.get(f"/api/properties/{self.property.id}/").status_code, 200
        )

    def test_owner_creation_is_pending_and_admin_can_only_moderate(self):
        payload = {
            "name": "New Pending Stay",
            "city": "Minglanilla",
            "lat": 10.26,
            "lng": 123.79,
        }
        self.client.force_login(self.admin)
        self.assertEqual(
            self.post_json("/api/dashboard/accommodations/", payload).status_code, 403
        )
        self.assertEqual(
            self.client.patch(
                f"/api/dashboard/accommodations/{self.property.id}/",
                data=json.dumps({"name": "Admin edit"}),
                content_type="application/json",
            ).status_code,
            403,
        )
        self.assertEqual(
            self.post_json(
                f"/api/dashboard/accommodations/{self.property.id}/rooms/",
                {"label": "Admin room"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.post_json(
                f"/api/dashboard/accommodations/{self.property.id}/photos/",
                {},
            ).status_code,
            403,
        )

        self.client.force_login(self.owner)
        created = self.post_json("/api/dashboard/accommodations/", payload)
        self.assertEqual(created.status_code, 201, created.content)
        created_property = created.json()["property"]
        self.assertEqual(created_property["approval_status"], "pending")
        self.assertFalse(created_property["featured"])
        self.assertEqual(
            self.patch_json(
                f"/api/dashboard/accommodations/{created_property['id']}/moderation/",
                {"approval_status": "approved"},
            ).status_code,
            403,
        )

        self.client.force_login(self.admin)
        self.assertEqual(
            self.post_json(
                f"/api/dashboard/accommodations/{created_property['id']}/featured/",
                {"featured": True},
            ).status_code,
            409,
        )
        approved = self.client.patch(
            f"/api/dashboard/accommodations/{created_property['id']}/moderation/",
            data=json.dumps({"approval_status": "approved"}),
            content_type="application/json",
        )
        self.assertEqual(approved.status_code, 200, approved.content)
        self.assertEqual(
            self.post_json(
                f"/api/dashboard/accommodations/{created_property['id']}/featured/",
                {"featured": True},
            ).status_code,
            200,
        )

    def test_rejected_owner_can_continue_editing_and_managing_rooms(self):
        self.client.force_login(self.admin)
        moderation = self.client.patch(
            f"/api/dashboard/accommodations/{self.property.id}/moderation/",
            data=json.dumps({"approval_status": "rejected", "rejection_reason": "Revise listing."}),
            content_type="application/json",
        )
        self.assertEqual(moderation.status_code, 200, moderation.content)
        self.client.force_login(self.owner)
        updated = self.client.patch(
            f"/api/dashboard/accommodations/{self.property.id}/",
            data=json.dumps({"name": "Revised Stay"}),
            content_type="application/json",
        )
        self.assertEqual(updated.status_code, 200, updated.content)
        room = self.post_json(
            f"/api/dashboard/accommodations/{self.property.id}/rooms/",
            {"label": "Room A", "price": 4500},
        )
        self.assertEqual(room.status_code, 201, room.content)

    def test_admin_can_unpublish_and_reapprove_listing(self):
        public = Client()
        self.client.force_login(self.admin)
        approved = self.patch_json(
            f"/api/dashboard/accommodations/{self.property.id}/moderation/",
            {"approval_status": "approved"},
        )
        self.assertEqual(approved.status_code, 200, approved.content)
        self.assertEqual(
            public.get(f"/api/properties/{self.property.id}/").status_code, 200
        )

        unpublished = self.patch_json(
            f"/api/dashboard/accommodations/{self.property.id}/moderation/",
            {"action": "unpublish"},
        )
        self.assertEqual(unpublished.status_code, 200, unpublished.content)
        self.assertEqual(unpublished.json()["approval_status"], "unpublished")
        self.assertEqual(
            public.get(f"/api/properties/{self.property.id}/").status_code, 404
        )

        reapproved = self.patch_json(
            f"/api/dashboard/accommodations/{self.property.id}/moderation/",
            {"approval_status": "approved"},
        )
        self.assertEqual(reapproved.status_code, 200, reapproved.content)
        self.assertEqual(reapproved.json()["approval_status"], "approved")
        self.assertEqual(
            public.get(f"/api/properties/{self.property.id}/").status_code, 200
        )

    def test_remove_listing_is_blocked_while_approved_occupants_exist(self):
        booking = Booking.objects.create(
            accommodation=self.property,
            seeker=self.seeker,
            move_in=date.today(),
            rental_end=date.today() + timedelta(days=30),
            rental_total_amount=Decimal("4500"),
            status="approved",
        )
        self.client.force_login(self.admin)
        blocked = self.client.delete(
            f"/api/dashboard/accommodations/{self.property.id}/"
        )
        self.assertEqual(blocked.status_code, 409, blocked.content)
        self.assertTrue(Accommodation.objects.filter(pk=self.property.pk).exists())

        booking.status = "cancelled"
        booking.save(update_fields=["status"])
        removed = self.client.delete(
            f"/api/dashboard/accommodations/{self.property.id}/"
        )
        self.assertEqual(removed.status_code, 200, removed.content)
        self.assertFalse(Accommodation.objects.filter(pk=self.property.pk).exists())


class AccountStatusTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            "status-admin@example.test", "Status Admin", "password-123", role="admin"
        )
        self.account = User.objects.create_user(
            "status-user@example.test", "Status User", "password-123", role="seeker"
        )
        self.admin_client = Client()
        self.admin_client.force_login(self.admin)
        self.account_client = Client()

    def patch_status(self, status, reason=""):
        return self.admin_client.patch(
            "/api/dashboard/users/",
            data=json.dumps({
                "id": self.account.id,
                "account_status": status,
                "status_reason": reason,
            }),
            content_type="application/json",
        )

    def test_suspend_deactivate_activate_and_reason_are_distinct(self):
        response = self.patch_status("suspended", "Policy review")
        self.assertEqual(response.status_code, 200, response.content)
        self.account.refresh_from_db()
        self.assertEqual(self.account.account_status, "suspended")
        self.assertFalse(self.account.is_active)
        self.assertEqual(self.account.status_reason, "Policy review")

        login = self.account_client.post(
            "/api/auth/login/",
            data=json.dumps({"email": self.account.email, "password": "password-123"}),
            content_type="application/json",
        )
        self.assertEqual(login.status_code, 403)
        self.assertIn("suspended", login.json()["error"].lower())
        self.assertIn("Policy review", login.json()["error"])

        self.assertEqual(self.patch_status("deactivated").status_code, 200)
        self.account.refresh_from_db()
        self.assertEqual(self.account.account_status, "deactivated")
        login = self.account_client.post(
            "/api/auth/login/",
            data=json.dumps({"email": self.account.email, "password": "password-123"}),
            content_type="application/json",
        )
        self.assertEqual(login.status_code, 403)
        self.assertIn("deactivated", login.json()["error"].lower())

        self.assertEqual(self.patch_status("active").status_code, 200)
        self.account.refresh_from_db()
        self.assertEqual(self.account.account_status, "active")
        self.assertTrue(self.account.is_active)
        self.assertEqual(self.account.status_reason, "")
        login = self.account_client.post(
            "/api/auth/login/",
            data=json.dumps({"email": self.account.email, "password": "password-123"}),
            content_type="application/json",
        )
        self.assertEqual(login.status_code, 200, login.content)

    def test_existing_account_session_receives_status_specific_api_message(self):
        self.account_client.force_login(self.account)
        self.assertEqual(
            self.account_client.get("/api/auth/me/").status_code, 200
        )
        self.assertEqual(self.patch_status("suspended", "Contact support").status_code, 200)
        response = self.account_client.get("/api/auth/me/")
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["account_status"], "suspended")
        self.assertIn("Contact support", response.json()["error"])

    def test_admin_user_list_reports_three_statuses_and_self_changes_are_blocked(self):
        self.patch_status("deactivated")
        response = self.admin_client.get("/api/dashboard/users/")
        row = next(item for item in response.json()["users"] if item["id"] == self.account.id)
        self.assertEqual(row["account_status"], "deactivated")
        self.assertIn("status_reason", row)
        self.assertEqual(
            self.admin_client.patch(
                "/api/dashboard/users/",
                data=json.dumps({"id": self.admin.id, "account_status": "suspended"}),
                content_type="application/json",
            ).status_code,
            400,
        )


class SeekerDashboardTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            "owner-dash@example.test", "Owner Dash", "password-123", role="owner"
        )
        self.seeker = User.objects.create_user(
            "seeker-dash@example.test", "Ana Seeker", "password-123", role="seeker"
        )
        self.accommodation = Accommodation.objects.create(
            owner=self.owner,
            name="Warm Stay",
            type="Boarding house",
            city="Minglanilla",
            address="Tulay",
            price=4500,
            lat=10.26,
            lng=123.8,
            approval_status="approved",
        )
        self.room = Room.objects.create(
            accommodation=self.accommodation, label="Room A", price=4500
        )
        self.booking = Booking.objects.create(
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.seeker,
            move_in=date.today(),
            rental_end=date.today() + timedelta(days=30),
            monthly_rent_snapshot=4500,
            rental_unit_price_snapshot=Decimal("4500"),
            rental_total_amount=Decimal("4500"),
            status="approved",
        )

    def post_json(self, path, body):
        return self.client.post(
            path, data=json.dumps(body), content_type="application/json"
        )

    def test_dashboard_requires_a_seeker_account(self):
        self.assertEqual(self.client.get("/api/seeker/").status_code, 401)
        self.client.force_login(self.owner)
        self.assertEqual(self.client.get("/api/seeker/").status_code, 403)

    def test_dashboard_lists_bookings_and_notifications(self):
        self.client.force_login(self.seeker)
        response = self.client.get("/api/seeker/")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["user"]["email"], "seeker-dash@example.test")
        self.assertEqual(len(data["bookings"]), 1)
        booking = data["bookings"][0]
        self.assertEqual(booking["property"], "Warm Stay")
        self.assertEqual(booking["space"], "Room A")
        self.assertEqual(booking["monthly_rate"], 4500)
        self.assertEqual(booking["status"], "approved")
        self.assertEqual(len(data["notifications"]), 1)
        self.assertEqual(data["notifications"][0]["kind"], "booking")
        self.assertEqual(data["notifications"][0]["booking_id"], self.booking.id)

    def test_seeker_can_update_profile(self):
        self.client.force_login(self.seeker)
        response = self.client.patch(
            "/api/auth/profile/",
            data=json.dumps({
                "name": "Ana Updated",
                "email": "seeker-dash@example.test",
                "phone": "+639171234567",
            }),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.seeker.refresh_from_db()
        self.assertEqual(self.seeker.name, "Ana Updated")
        self.assertEqual(self.seeker.email, "seeker-dash@example.test")
        self.assertEqual(self.seeker.phone, "+639171234567")
        self.assertEqual(response.json()["user"]["phone"], "+639171234567")

    def test_profile_endpoint_rejects_unverified_email_change(self):
        self.client.force_login(self.seeker)
        response = self.client.patch(
            "/api/auth/profile/",
            data=json.dumps({"email": "new-address@example.test"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)
        self.seeker.refresh_from_db()
        self.assertEqual(self.seeker.email, "seeker-dash@example.test")

    @override_settings(
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
        DEFAULT_FROM_EMAIL="Staybnb <no-reply@example.test>",
        APP_BASE_URL="http://localhost:5173",
    )
    def test_email_change_requires_and_accepts_one_time_email_confirmation(self):
        self.client.force_login(self.seeker)
        request_response = self.client.post(
            "/api/auth/email-change/request/",
            data=json.dumps({"email": "new-address@example.test"}),
            content_type="application/json",
        )
        self.assertEqual(request_response.status_code, 202, request_response.content)
        self.seeker.refresh_from_db()
        self.assertEqual(self.seeker.email, "seeker-dash@example.test")
        self.assertEqual(len(mail.outbox), 1)
        token_match = re.search(r"#token=([A-Za-z0-9_-]+)", mail.outbox[0].body)
        self.assertIsNotNone(token_match)
        self.client.logout()

        confirmation_response = self.client.post(
            "/api/auth/email-change/confirm/",
            data=json.dumps({"token": token_match.group(1)}),
            content_type="application/json",
        )
        self.assertEqual(confirmation_response.status_code, 200, confirmation_response.content)
        self.seeker.refresh_from_db()
        self.assertEqual(self.seeker.email, "new-address@example.test")
        self.assertEqual(confirmation_response.json()["email"], "new-address@example.test")

        replay_response = self.client.post(
            "/api/auth/email-change/confirm/",
            data=json.dumps({"token": token_match.group(1)}),
            content_type="application/json",
        )
        self.assertEqual(replay_response.status_code, 400)

    @override_settings(
        EMAIL_BACKEND="django.core.mail.backends.smtp.EmailBackend",
        DEFAULT_FROM_EMAIL="",
        EMAIL_HOST="",
    )
    def test_email_change_request_requires_mail_configuration(self):
        self.client.force_login(self.seeker)
        response = self.client.post(
            "/api/auth/email-change/request/",
            data=json.dumps({"email": "new-address@example.test"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 503)
        self.assertFalse(EmailChangeRequest.objects.exists())

    @override_settings(
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
        DEFAULT_FROM_EMAIL="Staybnb <no-reply@example.test>",
    )
    def test_email_change_request_rejects_existing_account_address(self):
        User.objects.create_user("taken@example.test", "Taken", "password-123")
        self.client.force_login(self.seeker)
        response = self.client.post(
            "/api/auth/email-change/request/",
            data=json.dumps({"email": "TAKEN@example.test"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertFalse(mail.outbox)
        self.assertFalse(EmailChangeRequest.objects.exists())

    def test_profile_phone_formats_are_normalized(self):
        self.client.force_login(self.seeker)
        for supplied in ("09171234567", "639171234567", "+639171234567"):
            response = self.client.post(
                "/api/auth/profile/",
                data=json.dumps({"phone": supplied}),
                content_type="application/json",
            )
            self.assertEqual(response.status_code, 200, response.content)
            self.seeker.refresh_from_db()
            self.assertEqual(self.seeker.phone, "+639171234567")

    def test_profile_rejects_invalid_phone_without_overwriting_saved_number(self):
        self.seeker.phone = "+639171234567"
        self.seeker.save(update_fields=["phone"])
        self.client.force_login(self.seeker)
        for supplied in ("0912345678", "08171234567", "+63 9171234567", "09ABC123456", ""):
            response = self.client.patch(
                "/api/auth/profile/",
                data=json.dumps({"phone": supplied}),
                content_type="application/json",
            )
            self.assertEqual(response.status_code, 400, response.content)
            self.seeker.refresh_from_db()
            self.assertEqual(self.seeker.phone, "+639171234567")

    def test_unchanged_legacy_phone_remains_compatible(self):
        self.seeker.phone = "+63 917 000 0000"
        self.seeker.save(update_fields=["phone"])
        self.client.force_login(self.seeker)
        response = self.client.patch(
            "/api/auth/profile/",
            data=json.dumps({"phone": "+63 917 000 0000", "name": "Updated"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.seeker.refresh_from_db()
        self.assertEqual(self.seeker.phone, "+63 917 000 0000")

    def test_profile_photo_over_two_megabytes_is_rejected(self):
        oversized = SimpleUploadedFile(
            "big-avatar.png",
            b"\x89PNG\r\n\x1a\n" + b"0" * (2 * 1024 * 1024),
            content_type="image/png",
        )
        self.client.force_login(self.seeker)
        response = self.client.post(
            "/api/auth/profile/",
            data={
                "name": self.seeker.name,
                "email": self.seeker.email,
                "phone": "",
                "avatar": oversized,
            },
        )
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("2 MB", response.json()["error"])
        self.seeker.refresh_from_db()
        self.assertFalse(self.seeker.avatar)

    def test_profile_photo_upload_persists_and_is_returned_after_reload(self):
        png = (
            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
            b"\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00"
            b"\x1f\x15\xc4\x89\x00\x00\x00\x0bIDATx\x9cc``\x00\x02\x00\x00\x05\x00\x01"
            b"\xa5\xf6E\x40\x00\x00\x00\x00IEND\xaeB`\x82"
        )
        with tempfile.TemporaryDirectory() as media_root, override_settings(MEDIA_ROOT=media_root):
            self.client.force_login(self.seeker)
            response = self.client.post(
                "/api/auth/profile/",
                data={
                    "name": self.seeker.name,
                    "email": self.seeker.email,
                    "phone": "",
                    "avatar": SimpleUploadedFile("profile.png", png, content_type="image/png"),
                },
            )
            self.assertEqual(response.status_code, 200, response.content)
            saved_path = response.json()["user"]["avatar"].split("/media/", 1)[-1]
            self.assertTrue(default_storage.exists(saved_path))
            reload_response = self.client.get("/api/seeker/")
            self.assertEqual(reload_response.status_code, 200)
            self.assertEqual(reload_response.json()["user"]["avatar"], response.json()["user"]["avatar"])

            replacement = self.client.post(
                "/api/auth/profile/",
                data={
                    "name": self.seeker.name,
                    "email": self.seeker.email,
                    "phone": "",
                    "avatar": SimpleUploadedFile("replacement.png", png, content_type="image/png"),
                },
            )
            self.assertEqual(replacement.status_code, 200, replacement.content)
            replacement_path = replacement.json()["user"]["avatar"].split("/media/", 1)[-1]
            self.assertTrue(default_storage.exists(replacement_path))
            self.assertFalse(default_storage.exists(saved_path))

    def test_profile_update_rejects_duplicate_email(self):
        User.objects.create_user(
            "taken@example.test", "Taken", "password-123", role="seeker"
        )
        self.client.force_login(self.seeker)
        response = self.client.patch(
            "/api/auth/profile/",
            data=json.dumps({"name": "Ana", "email": "taken@example.test", "phone": ""}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)
        self.seeker.refresh_from_db()
        self.assertEqual(self.seeker.email, "seeker-dash@example.test")

    def test_seeker_can_change_password(self):
        self.client.force_login(self.seeker)
        response = self.post_json(
            "/api/auth/password/",
            {
                "current_password": "password-123",
                "new_password": "new-password-456",
                "confirm_password": "new-password-456",
            },
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.seeker.refresh_from_db()
        self.assertTrue(self.seeker.check_password("new-password-456"))

    def test_password_change_rejects_wrong_current_password(self):
        self.client.force_login(self.seeker)
        response = self.post_json(
            "/api/auth/password/",
            {
                "current_password": "wrong-password",
                "new_password": "new-password-456",
                "confirm_password": "new-password-456",
            },
        )
        self.assertEqual(response.status_code, 400)
        self.seeker.refresh_from_db()
        self.assertTrue(self.seeker.check_password("password-123"))


class BookingReviewTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            "review-owner@example.test", "Review Owner", "password-123", role="owner"
        )
        self.seeker = User.objects.create_user(
            "review-seeker@example.test", "Review Seeker", "password-123", role="seeker"
        )
        self.other = User.objects.create_user(
            "review-other@example.test", "Review Other", "password-123", role="seeker"
        )
        self.accommodation = Accommodation.objects.create(
            owner=self.owner,
            name="Review Stay",
            type="Boarding house",
            city="Minglanilla",
            address="Tulay",
            price=4500,
            lat=10.26,
            lng=123.8,
            approval_status="approved",
        )
        self.room = Room.objects.create(
            accommodation=self.accommodation, label="Room 2", price=4500
        )
        self.ended = Booking.objects.create(
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.seeker,
            move_in=date.today() - timedelta(days=60),
            rental_end=date.today() - timedelta(days=2),
            monthly_rent_snapshot=4500,
            rental_unit_price_snapshot=Decimal("4500"),
            rental_total_amount=Decimal("4500"),
            status="approved",
        )
        self.ongoing = Booking.objects.create(
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.seeker,
            move_in=date.today() - timedelta(days=10),
            rental_end=date.today() + timedelta(days=10),
            monthly_rent_snapshot=4500,
            rental_unit_price_snapshot=Decimal("4500"),
            rental_total_amount=Decimal("4500"),
            status="approved",
        )

    def post_json(self, path, body):
        return self.client.post(
            path, data=json.dumps(body), content_type="application/json"
        )

    def payload(self, booking_id, **overrides):
        body = {
            "booking_id": booking_id,
            "overall_rating": 5,
            "cleanliness_rating": 4,
            "accuracy_rating": 5,
            "communication_rating": 4,
            "location_rating": 5,
            "value_rating": 4,
            "tags": ["Reliable Wi-Fi", "Safe & quiet area"],
            "comment": "Quiet room and a responsive landlord.",
        }
        body.update(overrides)
        return body

    def test_review_requires_a_past_checkout(self):
        self.client.force_login(self.seeker)
        response = self.post_json("/api/reviews/", self.payload(self.ongoing.id))
        self.assertEqual(response.status_code, 403)
        self.assertIn("after checkout", response.json()["error"])

    def test_create_review_maps_legacy_fields(self):
        self.client.force_login(self.seeker)
        response = self.post_json("/api/reviews/", self.payload(self.ended.id))
        self.assertEqual(response.status_code, 201, response.content)
        review = Review.objects.get(booking=self.ended)
        self.assertEqual(review.overall_rating, 5)
        self.assertEqual(review.rating, 10)
        self.assertEqual(review.cleanliness_rating, 8)
        self.assertEqual(review.location_rating, 10)
        self.assertEqual(review.accuracy_rating, 5)
        self.assertEqual(review.communication_rating, 4)
        self.assertEqual(review.value_rating, 4)
        self.assertEqual(review.tags, '["Reliable Wi-Fi", "Safe & quiet area"]')
        self.assertEqual(response.json()["review"]["overall_rating"], 5)
        self.assertEqual(response.json()["review"]["cleanliness_rating"], 4)

    def test_one_review_per_booking(self):
        self.client.force_login(self.seeker)
        first = self.post_json("/api/reviews/", self.payload(self.ended.id))
        self.assertEqual(first.status_code, 201)
        duplicate = self.post_json("/api/reviews/", self.payload(self.ended.id))
        self.assertEqual(duplicate.status_code, 409)

    def test_update_review(self):
        self.client.force_login(self.seeker)
        created = self.post_json("/api/reviews/", self.payload(self.ended.id))
        review_id = created.json()["review"]["id"]
        response = self.client.put(
            f"/api/reviews/{review_id}/",
            data=json.dumps(self.payload(self.ended.id, overall_rating=4, comment="Updated stay notes.")),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["review"]["overall_rating"], 4)
        review = Review.objects.get(pk=review_id)
        self.assertEqual(review.rating, 8)
        self.assertEqual(review.comment, "Updated stay notes.")

    def test_other_seeker_cannot_update_review(self):
        self.client.force_login(self.seeker)
        created = self.post_json("/api/reviews/", self.payload(self.ended.id))
        review_id = created.json()["review"]["id"]
        self.client.force_login(self.other)
        response = self.client.put(
            f"/api/reviews/{review_id}/",
            data=json.dumps(self.payload(self.ended.id)),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)

    def test_dashboard_exposes_review_state(self):
        self.client.force_login(self.seeker)
        data = self.client.get("/api/seeker/").json()
        rows = {row["id"]: row for row in data["bookings"]}
        self.assertTrue(rows[self.ended.id]["can_review"])
        self.assertFalse(rows[self.ongoing.id]["can_review"])
        self.assertIsNone(rows[self.ended.id]["review"])


class AccountEmailValidationTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            "admin@example.test", "Admin", "password-123", role="admin"
        )

    def post_admin_account(self, **overrides):
        payload = {
            "name": "New Person",
            "email": "new@example.test",
            "password": "password-123",
            "role": "staff",
        }
        payload.update(overrides)
        return self.client.post(
            "/api/dashboard/users/",
            data=json.dumps(payload),
            content_type="application/json",
        )

    def test_admin_create_rejects_incomplete_email(self):
        self.client.force_login(self.admin)
        response = self.post_admin_account(email="dsd@gma")

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"], "Enter a valid email address.")
        self.assertFalse(User.objects.filter(name="New Person").exists())

    def test_admin_create_rejects_mistyped_gmail_domains(self):
        self.client.force_login(self.admin)
        for email in (
            "test@gmail.co",
            "test@gmail.con",
            "test@gmail.cm",
            "test@gmail.om",
        ):
            with self.subTest(email=email):
                response = self.post_admin_account(email=email)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(
                    response.json()["error"],
                    "Invalid email domain — Gmail addresses must end in @gmail.com.",
                )
        self.assertFalse(User.objects.filter(name="New Person").exists())

    def test_admin_create_allows_exact_gmail_domain(self):
        self.client.force_login(self.admin)
        response = self.post_admin_account(email="new.person@gmail.com")

        self.assertEqual(response.status_code, 201, response.content)
        self.assertTrue(User.objects.filter(email="new.person@gmail.com").exists())

    def test_admin_create_normalizes_email_and_rejects_duplicate_case_insensitively(self):
        self.client.force_login(self.admin)
        created = self.post_admin_account(
            name="New Person", email="  New.Person@Example.Test "
        )

        self.assertEqual(created.status_code, 201, created.content)
        self.assertTrue(User.objects.filter(email="new.person@example.test").exists())

        duplicate = self.post_admin_account(
            name="Duplicate Person", email="NEW.PERSON@example.TEST"
        )
        self.assertEqual(duplicate.status_code, 400)
        self.assertEqual(
            duplicate.json()["error"], "That email is already registered."
        )
        self.assertFalse(User.objects.filter(name="Duplicate Person").exists())

    def test_admin_create_requires_an_eight_character_password(self):
        self.client.force_login(self.admin)
        response = self.post_admin_account(password="short")

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json()["error"], "Password must be at least 8 characters."
        )
        self.assertFalse(User.objects.filter(name="New Person").exists())

    def test_admin_user_list_includes_member_since_timestamp(self):
        self.client.force_login(self.admin)
        response = self.client.get("/api/dashboard/users/")

        self.assertEqual(response.status_code, 200)
        row = next(
            item for item in response.json()["users"] if item["id"] == self.admin.id
        )
        self.assertEqual(row["created_at"], self.admin.created_at.isoformat())

    def test_register_rejects_incomplete_and_duplicate_emails(self):
        invalid = self.client.post(
            "/api/auth/register/",
            data=json.dumps(
                {
                    "name": "Register User",
                    "email": "dsd@gma",
                    "password": "password-123",
                    "confirm": "password-123",
                    "role": "seeker",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(invalid.status_code, 400)
        self.assertFalse(User.objects.filter(name="Register User").exists())

        User.objects.create_user("taken@example.test", "Taken", "password-123")
        duplicate = self.client.post(
            "/api/auth/register/",
            data=json.dumps(
                {
                    "name": "Register User",
                    "email": "TAKEN@example.test",
                    "password": "password-123",
                    "confirm": "password-123",
                    "role": "seeker",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(duplicate.status_code, 400)
        self.assertEqual(
            duplicate.json()["error"], "That email is already registered."
        )
        self.assertFalse(User.objects.filter(name="Register User").exists())

    def test_register_rejects_mistyped_gmail_domains(self):
        response = self.client.post(
            "/api/auth/register/",
            data=json.dumps(
                {
                    "name": "Register User",
                    "email": "test@gmail.co",
                    "password": "password-123",
                    "confirm": "password-123",
                    "role": "seeker",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json()["error"],
            "Invalid email domain — Gmail addresses must end in @gmail.com.",
        )
        self.assertFalse(User.objects.filter(name="Register User").exists())

        allowed = self.client.post(
            "/api/auth/register/",
            data=json.dumps(
                {
                    "name": "Register User",
                    "email": "register.user@gmail.com",
                    "password": "password-123",
                    "confirm": "password-123",
                    "role": "seeker",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(allowed.status_code, 201, allowed.content)
        self.assertTrue(User.objects.filter(email="register.user@gmail.com").exists())


class DemoAccountTests(TestCase):
    @override_settings(DEBUG=True)
    def test_demo_accounts_only_lists_seeded_matching_accounts(self):
        from .demo_accounts import DEMO_ACCOUNTS

        for account in DEMO_ACCOUNTS:
            User.objects.create_user(
                email=account["email"],
                name=account["label"],
                password=account["password"],
                role=account["role"],
            )

        response = self.client.get("/api/auth/demo-accounts/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [account["role"] for account in response.json()["accounts"]],
            ["Admin", "Owner", "Staff", "Seeker"],
        )

    @override_settings(DEBUG=False)
    def test_demo_accounts_are_hidden_when_debug_is_disabled(self):
        response = self.client.get("/api/auth/demo-accounts/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["accounts"], [])


class SeekerPreferenceTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            "pref-owner@example.test", "Pref Owner", "password-123", role="owner"
        )
        self.seeker = User.objects.create_user(
            "pref-seeker@example.test", "Pref Seeker", "password-123", role="seeker"
        )
        self.matching = Accommodation.objects.create(
            owner=self.owner,
            name="Tulay Boarding",
            type="Boarding house",
            city="Minglanilla",
            address="Tulay",
            price=3000,
            max_occupants=4,
            lat=10.2389,
            lng=123.7914,
            status="active",
            approval_status="approved",
            facilities="Wi-Fi\nParking\nKitchen access",
            rules="Visitors allowed. No curfew.",
        )
        Room.objects.create(
            accommodation=self.matching,
            label="Room A",
            price=3000,
            max_occupants=2,
            status="available",
        )
        self.mismatched = Accommodation.objects.create(
            owner=self.owner,
            name="Camp 7 House",
            type="House",
            city="Minglanilla",
            address="Camp 7",
            price=12000,
            max_occupants=2,
            lat=10.3241,
            lng=123.7643,
            status="active",
            approval_status="approved",
            facilities="Aircon",
            rules="No visitors. No pets. Curfew at 10 PM.",
        )

    def post_json(self, path, body, method="post"):
        return getattr(self.client, method)(
            path, data=json.dumps(body), content_type="application/json"
        )

    def preference_payload(self, **overrides):
        payload = {
            "min_budget": 2000,
            "max_budget": 4000,
            "barangay": "Tulay",
            "accommodation_type": "Boarding house",
            "number_of_occupants": 2,
            "planned_stay_months": 6,
            "destination_key": "tulay",
            "amenities": ["wifi", "parking"],
            "wants_visitors_allowed": True,
            "has_pets": False,
            "accepts_curfew": True,
        }
        payload.update(overrides)
        return payload

    def test_seeker_can_save_read_and_reset_preferences(self):
        self.client.force_login(self.seeker)
        saved = self.post_json(
            "/api/seeker/preferences/", self.preference_payload()
        )
        self.assertEqual(saved.status_code, 200, saved.content)
        preferences = saved.json()["preferences"]
        self.assertEqual(preferences["barangay"], "Tulay")
        self.assertEqual(preferences["planned_stay_months"], 6)
        self.assertEqual(preferences["amenities"], ["wifi", "parking"])
        self.assertEqual(preferences["destination_label"], "Tulay")
        self.assertTrue(SeekerPreference.objects.filter(user=self.seeker).exists())

        fetched = self.client.get("/api/seeker/preferences/")
        self.assertEqual(fetched.status_code, 200)
        self.assertEqual(fetched.json()["preferences"]["max_budget"], 4000)
        self.assertIn("landmarks", fetched.json()["options"])

        dashboard = self.client.get("/api/seeker/").json()
        self.assertEqual(dashboard["preferences"]["accommodation_type"], "Boarding house")
        self.assertIn("amenities", dashboard["preference_options"])

        listing_payload = self.client.get("/api/properties/").json()
        listing = listing_payload["results"]
        self.assertEqual(listing_payload["filters"]["sort"], "best_match")
        self.assertEqual(listing[0]["id"], self.matching.id)
        scores = [item["suitability"]["score"] for item in listing]
        self.assertEqual(scores, sorted(scores, reverse=True))

        newest_payload = self.client.get("/api/properties/?sort=newest").json()
        self.assertEqual(newest_payload["filters"]["sort"], "newest")
        self.assertEqual(newest_payload["results"][0]["id"], self.mismatched.id)

        matching_row = next(item for item in listing if item["id"] == self.matching.id)
        mismatched_row = next(item for item in listing if item["id"] == self.mismatched.id)
        self.assertEqual(matching_row["barangay"], "Tulay")
        self.assertGreater(
            matching_row["suitability"]["score"],
            mismatched_row["suitability"]["score"],
        )
        self.assertGreaterEqual(matching_row["suitability"]["score"], 75)
        self.assertEqual(len(matching_row["suitability"]["breakdown"]), 4)

        detail = self.client.get(f"/api/properties/{self.matching.id}/")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["seeker_preferences"]["planned_stay_months"], 6)
        self.assertEqual(
            detail.json()["property"]["suitability"]["score"],
            matching_row["suitability"]["score"],
        )

        reset = self.client.delete("/api/seeker/preferences/")
        self.assertEqual(reset.status_code, 200, reset.content)
        self.assertFalse(SeekerPreference.objects.filter(user=self.seeker).exists())
        after = self.client.get("/api/properties/").json()["results"]
        self.assertNotIn(
            "suitability", next(item for item in after if item["id"] == self.matching.id)
        )

        self.client.logout()
        guest_payload = self.client.get("/api/properties/").json()
        self.assertEqual(guest_payload["filters"]["sort"], "newest")

    def test_suitability_survives_sparse_property_data(self):
        sparse = Accommodation.objects.create(
            owner=self.owner,
            name="Sparse Apartment",
            type="Apartment",
            city="Minglanilla",
            address="",
            price=0,
            max_occupants=1,
            lat=None,
            lng=None,
            status="active",
            approval_status="approved",
            facilities="",
            rules="",
        )
        self.client.force_login(self.seeker)
        saved = self.post_json(
            "/api/seeker/preferences/",
            self.preference_payload(
                barangay="",
                destination_key="",
                amenities=[],
                wants_visitors_allowed=False,
            ),
        )
        self.assertEqual(saved.status_code, 200, saved.content)

        payload = self.client.get("/api/properties/").json()
        self.assertEqual(payload["filters"]["sort"], "best_match")
        self.assertTrue(
            all("suitability" in item for item in payload["results"]),
            "every approved listing should receive a suitability payload",
        )
        row = next(item for item in payload["results"] if item["id"] == sparse.id)
        self.assertIsInstance(row["suitability"]["score"], int)
        self.assertGreaterEqual(row["suitability"]["score"], 0)
        self.assertLessEqual(row["suitability"]["score"], 100)
        self.assertEqual(len(row["suitability"]["breakdown"]), 4)

    def test_custom_tags_flow_into_suitability_and_owner_listings(self):
        # Owner creates a listing with free-form tags alongside standard fields.
        self.client.force_login(self.owner)
        created = self.post_json(
            "/api/dashboard/accommodations/",
            {
                "name": "Tagged Boarding",
                "type": "Boarding house",
                "city": "Minglanilla",
                "address": "Tulay",
                "price": 3200,
                "max_occupants": 4,
                "lat": 10.2389,
                "lng": 123.7914,
                "facilities": "Wi-Fi",
                "description": "Quiet place near the highway.",
                "rules": "Visitors allowed.",
                "custom_tags": "Female only, Sub-meter, Near highway",
            },
        )
        self.assertEqual(created.status_code, 201, created.content)
        property_body = created.json()["property"]
        self.assertEqual(
            property_body["custom_tags"], ["Female only", "Sub-meter", "Near highway"]
        )
        tagged_id = property_body["id"]
        Accommodation.objects.filter(id=tagged_id).update(
            approval_status="approved", status="active"
        )

        # Seeker asks for a mix of standard amenities and custom needs.
        self.client.force_login(self.seeker)
        saved = self.post_json(
            "/api/seeker/preferences/",
            self.preference_payload(
                custom_tags="Wi-Fi, Sub-meter, Near highway, Female only, Pet friendly",
            ),
        )
        self.assertEqual(saved.status_code, 200, saved.content)
        self.assertEqual(
            saved.json()["preferences"]["custom_tags"],
            ["Wi-Fi", "Sub-meter", "Near highway", "Female only", "Pet friendly"],
        )

        payload = self.client.get("/api/properties/").json()
        row = next(item for item in payload["results"] if item["id"] == tagged_id)
        suitability = row["suitability"]
        items = {item["label"]: item for item in suitability["preferences"]}
        self.assertTrue(items["Sub-meter"]["matched"])
        self.assertTrue(items["Near highway"]["matched"])
        self.assertTrue(items["Female only"]["matched"])
        self.assertFalse(items["Pet friendly"]["matched"])
        self.assertEqual(items["Sub-meter"]["kind"], "custom")
        # Custom keyword matches stay unconfirmed so the seeker verifies them.
        self.assertFalse(items["Sub-meter"]["confirmed"])
        self.assertEqual(
            suitability["requested_count"], len(suitability["preferences"])
        )
        self.assertEqual(
            suitability["matched_count"],
            sum(1 for item in suitability["preferences"] if item["matched"]),
        )

    def test_preferences_are_restricted_to_seekers_and_validated(self):
        anonymous = self.post_json(
            "/api/seeker/preferences/", self.preference_payload()
        )
        self.assertEqual(anonymous.status_code, 401)

        self.client.force_login(self.owner)
        forbidden = self.post_json(
            "/api/seeker/preferences/", self.preference_payload()
        )
        self.assertEqual(forbidden.status_code, 403)

        self.client.force_login(self.seeker)
        invalid_budget = self.post_json(
            "/api/seeker/preferences/",
            self.preference_payload(min_budget=9000, max_budget=1000),
        )
        self.assertEqual(invalid_budget.status_code, 400)

        invalid_barangay = self.post_json(
            "/api/seeker/preferences/",
            self.preference_payload(barangay="Not a barangay"),
        )
        self.assertEqual(invalid_barangay.status_code, 400)

        invalid_amenity = self.post_json(
            "/api/seeker/preferences/",
            self.preference_payload(amenities=["helipad"]),
        )
        self.assertEqual(invalid_amenity.status_code, 400)


class CsrfTests(TestCase):
    def test_mutation_requires_csrf_token(self):
        client = Client(enforce_csrf_checks=True)
        response = client.post(
            "/api/auth/login/",
            data=json.dumps({"email": "nobody@example.test", "password": "no-password"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)
