import json
from datetime import date, timedelta

from django.test import Client, TestCase

from .models import Accommodation, Booking, Inquiry, Room, StaffAssignment, User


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
            city="Cebu City",
            price=5000,
            lat=10.3,
            lng=123.9,
        )
        self.room = Room.objects.create(
            accommodation=self.accommodation, label="Room 1", price=5000
        )
        StaffAssignment.objects.create(
            staff=self.staff, accommodation=self.accommodation, can_edit_location=True
        )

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
            {"name": "Changed Name", "lat": 10.4, "lng": 124.0},
        )
        self.assertEqual(response.status_code, 200)
        self.accommodation.refresh_from_db()
        self.assertEqual(self.accommodation.name, "Sample House")
        self.assertEqual(self.accommodation.lat, 10.4)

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


class CsrfTests(TestCase):
    def test_mutation_requires_csrf_token(self):
        client = Client(enforce_csrf_checks=True)
        response = client.post(
            "/api/auth/login/",
            data=json.dumps({"email": "nobody@example.test", "password": "no-password"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)
