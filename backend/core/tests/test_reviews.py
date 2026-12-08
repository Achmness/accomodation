"""Booking review coverage."""

from .common import *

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




