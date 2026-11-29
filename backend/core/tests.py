import json
import os
import time
from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import patch
from types import SimpleNamespace

import requests
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from .models import Accommodation, Booking, Inquiry, Payment, PaymentReceipt, PaymentSchedule, PropertyImage, RentalPricing, Review, Room, StaffAssignment, StaffPermission, User
from .rental import add_months, create_move_in_payment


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
            lat=10.3,
            lng=123.9,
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
            {"name": "Changed Name", "lat": 10.25, "lng": 123.75},
        )
        self.assertEqual(response.status_code, 200)
        self.accommodation.refresh_from_db()
        self.assertEqual(self.accommodation.name, "Sample House")
        self.assertEqual(self.accommodation.lat, 10.25)

        denied = self.client.delete(
            f"/api/dashboard/accommodations/{self.accommodation.id}/"
        )
        self.assertEqual(denied.status_code, 403)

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
        house = Accommodation.objects.create(owner=self.owner, name="House A", type="House", city="Minglanilla", price=12000, max_occupants=4)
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

    def test_move_in_payment_is_full_rent_and_blocks_late_payment(self):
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

        switched = self.post_json(f"/api/payments/bookings/{booking.id}/maya/", {})
        self.assertEqual(switched.status_code, 409)
        self.assertIn("already pending", switched.json()["error"])

        late = Booking.objects.create(
            accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today() - timedelta(days=1), rental_total_amount=Decimal("500"),
            status="approved",
        )
        rejected = self.post_json(f"/api/payments/bookings/{late.id}/cash/", {})
        self.assertEqual(rejected.status_code, 409)
        self.assertIn("move-in date has passed", rejected.json()["error"])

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
        accepted = self.post_json(f"/api/payments/{payment.id}/cash-confirm/", {})
        self.assertEqual(accepted.status_code, 200, accepted.content)
        payment.refresh_from_db()
        schedule.refresh_from_db()
        self.assertEqual(payment.status, "paid")
        self.assertEqual(schedule.status, "paid")
        self.assertEqual(payment.verified_by_id, self.staff.id)
        self.assertTrue(PaymentReceipt.objects.filter(payment=payment).exists())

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
        self.assertEqual(get.call_count, 1)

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
    @patch("core.feature_views.requests.post")
    def test_maya_checkout_uses_server_amount_and_returns_hosted_url(self, post):
        booking = Booking.objects.create(accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today(), rental_end=date.today()+timedelta(days=7), rental_total_amount=Decimal("1250.50"), status="approved")
        schedule = PaymentSchedule.objects.create(booking=booking, amount_due=Decimal("1250.50"), due_date=date.today())
        post.return_value = SimpleNamespace(status_code=200,
            json=lambda: {"checkoutId": "maya-checkout-1", "redirectUrl": "https://checkout.maya.ph/session"},
            raise_for_status=lambda: None)
        self.client.force_login(self.seeker)
        with patch.dict(os.environ, {"MAYA_MODE": "sandbox", "MAYA_PUBLIC_KEY": "public-test", "MAYA_SECRET_KEY": "secret-test"}):
            response = self.post_json(f"/api/payments/bookings/{booking.id}/maya/", {})
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["checkout_url"], "https://checkout.maya.ph/session")
        payment = Payment.objects.get(schedule=schedule)
        self.assertEqual(payment.amount, Decimal("1250.50"))
        self.assertEqual(payment.status, "pending")
        self.assertEqual(payment.maya_payment_id, "maya-checkout-1")
        self.assertEqual(post.call_args.args[0], "https://pg-sandbox.paymaya.com/checkout/v1/checkouts")
        self.assertEqual(post.call_args.kwargs["auth"], ("public-test", ""))
        sent = post.call_args.kwargs["json"]
        self.assertEqual(sent["totalAmount"], {"value": 1250.5, "currency": "PHP"})
        self.assertEqual(sent["requestReferenceNumber"], payment.reference_number)

    @patch.dict(os.environ, {"MAYA_MODE": "sandbox"})
    @patch("core.feature_views.requests.post")
    def test_maya_checkout_failure_does_not_expose_credentials(self, post):
        booking = Booking.objects.create(accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today(), rental_end=date.today()+timedelta(days=7), rental_total_amount=Decimal("1250.50"), status="approved")
        schedule = PaymentSchedule.objects.create(booking=booking, amount_due=Decimal("1250.50"), due_date=date.today())
        failure = SimpleNamespace(status_code=401, raise_for_status=lambda: (_ for _ in ()).throw(
            requests.HTTPError("unauthorized", response=SimpleNamespace(status_code=401))))
        post.return_value = failure
        self.client.force_login(self.seeker)
        with patch.dict(os.environ, {"MAYA_MODE": "sandbox", "MAYA_PUBLIC_KEY": "public-test", "MAYA_SECRET_KEY": "private-never-log"}):
            response = self.post_json(f"/api/payments/bookings/{booking.id}/maya/", {})
        self.assertEqual(response.status_code, 502)
        self.assertEqual(Payment.objects.get(schedule=schedule).status, "failed")
        self.assertNotIn("private-never-log", str(response.content))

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
            lat=10.3,
            lng=123.8,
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
                "email": "ana-updated@example.test",
                "phone": "+63 917 000 0000",
            }),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.seeker.refresh_from_db()
        self.assertEqual(self.seeker.name, "Ana Updated")
        self.assertEqual(self.seeker.email, "ana-updated@example.test")
        self.assertEqual(self.seeker.phone, "+63 917 000 0000")
        self.assertEqual(response.json()["user"]["phone"], "+63 917 000 0000")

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
            lat=10.3,
            lng=123.8,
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


class CsrfTests(TestCase):
    def test_mutation_requires_csrf_token(self):
        client = Client(enforce_csrf_checks=True)
        response = client.post(
            "/api/auth/login/",
            data=json.dumps({"email": "nobody@example.test", "password": "no-password"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)
