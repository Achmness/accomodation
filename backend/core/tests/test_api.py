"""Cross-cutting API, public endpoint, and CSRF coverage."""

from .common import *
from ..views.common import _distance_to_minglanilla_boundary_meters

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
        self.seeker.identity_verification_status = "approved"
        self.seeker.save(update_fields=["identity_verification_status"])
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
        StaffPermission.objects.create(assignment=assignment, code="manage_requests")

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

    def test_staff_have_read_only_access_to_assigned_accommodations(self):
        self.client.force_login(self.staff)
        response = self.post_json(
            f"/api/dashboard/accommodations/{self.accommodation.id}/",
            {"name": "Changed Name", "lat": 10.25, "lng": 123.78},
        )
        self.assertEqual(response.status_code, 403)
        self.accommodation.refresh_from_db()
        self.assertEqual(self.accommodation.name, "Sample House")
        self.assertEqual(self.accommodation.lat, 10.26)

        # Staff can still read the property and its rooms.
        detail = self.client.get(
            f"/api/dashboard/accommodations/{self.accommodation.id}/"
        )
        self.assertEqual(detail.status_code, 200)
        self.assertFalse(detail.json()["property"]["permissions"]["details"])
        self.assertFalse(detail.json()["property"]["permissions"]["location"])
        self.assertFalse(detail.json()["property"]["permissions"]["manage"])
        self.assertEqual(
            self.client.get(
                f"/api/dashboard/accommodations/{self.accommodation.id}/rooms/"
            ).status_code,
            200,
        )

        # Room mutations and photo changes are blocked.
        self.assertEqual(
            self.post_json(
                f"/api/dashboard/accommodations/{self.accommodation.id}/rooms/",
                {"label": "Sneaky room", "price": 1000, "room_type": "single"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.delete(
                f"/api/dashboard/accommodations/{self.accommodation.id}/rooms/",
                data=json.dumps({"room_id": self.room.id}),
                content_type="application/json",
            ).status_code,
            403,
        )
        self.assertEqual(
            self.post_json(
                f"/api/dashboard/accommodations/{self.accommodation.id}/photos/",
                {"image_id": 1},
            ).status_code,
            403,
        )

        denied = self.client.delete(
            f"/api/dashboard/accommodations/{self.accommodation.id}/"
        )
        self.assertEqual(denied.status_code, 405)
        self.assertIn("cannot be permanently deleted", denied.json()["error"])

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

    def test_assigned_staff_can_decide_booking(self):
        booking = Booking.objects.create(
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.seeker,
            move_in=date.today() + timedelta(days=14),
            rental_total_amount=Decimal("500"),
        )
        self.client.force_login(self.staff)
        response = self.post_json(
            "/api/dashboard/requests/",
            {"kind": "booking", "id": booking.id, "status": "approved"},
        )
        self.assertEqual(response.status_code, 200, response.content)
        booking.refresh_from_db()
        self.assertEqual(booking.status, "awaiting_payment")
        self.assertTrue(booking.approved_at)
        self.assertTrue(PaymentSchedule.objects.filter(booking=booking).exists())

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
        self.assertEqual(payment.due_date, start)

    def test_move_in_payment_is_full_rent_and_blocked_after_deadline(self):
        booking = Booking.objects.create(
            accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today() + timedelta(days=5), rental_total_amount=Decimal("1500"),
            status="approved",
        )
        payment = create_move_in_payment(booking)
        self.assertEqual(payment.amount_due, Decimal("1500"))
        self.assertEqual(payment.due_date, booking.move_in)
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
        cash_rejected = self.post_json(f"/api/payments/bookings/{late.id}/cash/", {})
        self.assertEqual(cash_rejected.status_code, 409)
        late.refresh_from_db()
        self.assertEqual(late.status, "expired")
        self.assertFalse(Payment.objects.filter(booking=late).exists())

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
                "floor": "ground",
                "cr_type": "private",
                "electricity_billing": "included",
                "water_billing": "included",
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

    def test_room_structured_fields_accept_labels_and_inclusions(self):
        self.client.force_login(self.owner)
        endpoint = f"/api/dashboard/accommodations/{self.accommodation.id}/rooms/"
        created = self.post_json(
            endpoint,
            {
                "room_number": "Front room",
                "monthly_price": 5200,
                "max_occupants": 2,
                "floor": "2nd floor",
                "cr_type": "Private CR",
                "gender_policy": "Female only",
                "electricity_billing": "Included in rent",
                "water_billing": "Sub-metered",
                "inclusions": ["Wi-Fi", "Bedframe", "Aircon"],
            },
        )
        self.assertEqual(created.status_code, 201, created.content)
        room = Room.objects.get(accommodation=self.accommodation, label="Front room")
        self.assertEqual(room.floor, "2nd")
        self.assertEqual(room.cr_type, "private")
        self.assertEqual(room.gender_policy, "female")
        self.assertEqual(room.electricity_billing, "included")
        self.assertEqual(room.water_billing, "sub_metered")
        self.assertEqual(room.inclusions, ["Wi-Fi", "Bedframe", "Aircon"])

        updated = self.post_json(
            endpoint,
            {"room_id": room.id, "floor": "4th floor+", "inclusions": "[\"Mattress\"]"},
        )
        self.assertEqual(updated.status_code, 200, updated.content)
        room.refresh_from_db()
        self.assertEqual(room.floor, "4th_plus")
        self.assertEqual(room.inclusions, ["Mattress"])

    def test_manage_staff_assigns_initial_permissions_and_rejects_missing_or_duplicate_accounts(self):
        new_staff = User.objects.create_user(
            "newstaff@example.test", "New Staff", "password-123", role="staff"
        )
        self.client.force_login(self.owner)
        missing = self.post_json(
            f"/api/dashboard/accommodations/{self.accommodation.id}/staff/",
            {"email": "missing@example.test", "can_manage_requests": True},
        )
        self.assertEqual(missing.status_code, 400)
        self.assertIn("staff account", missing.json()["error"].lower())

        created = self.post_json(
            f"/api/dashboard/accommodations/{self.accommodation.id}/staff/",
            {
                "email": new_staff.email,
                "can_manage_requests": True,
                "can_confirm_cash_payments": True,
            },
        )
        self.assertEqual(created.status_code, 201, created.content)

        duplicate = self.post_json(
            f"/api/dashboard/accommodations/{self.accommodation.id}/staff/",
            {"email": new_staff.email, "can_manage_requests": True},
        )
        self.assertEqual(duplicate.status_code, 409)
        self.assertIn("already assigned", duplicate.json()["error"].lower())

        listed = self.client.get(f"/api/dashboard/accommodations/{self.accommodation.id}/staff/")
        self.assertEqual(listed.status_code, 200)
        assigned = next(item for item in listed.json()["staff"] if item["email"] == new_staff.email)
        self.assertTrue(assigned["can_manage_requests"])
        self.assertTrue(assigned["can_confirm_cash_payments"])

        toggled = self.client.patch(
            f"/api/dashboard/accommodations/{self.accommodation.id}/staff/",
            data=json.dumps(
                {
                    "staff_id": assigned["id"],
                    "can_manage_requests": False,
                    "can_confirm_cash_payments": True,
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(toggled.status_code, 200, toggled.content)
        listed = self.client.get(f"/api/dashboard/accommodations/{self.accommodation.id}/staff/")
        assigned = next(item for item in listed.json()["staff"] if item["email"] == new_staff.email)
        self.assertFalse(assigned["can_manage_requests"])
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

    def test_move_in_payment_deadline_is_the_move_in_date(self):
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
            due_date=date(2026, 12, 4),
        )
        self.client.force_login(self.seeker)

        expectations = (
            (date(2026, 12, 3), "unpaid", "pending", True),
            (date(2026, 12, 4), "due", "pending", True),
        )
        for today, payment_status, schedule_status, can_pay in expectations:
            with patch("django.utils.timezone.localdate", return_value=today):
                response = self.client.get("/api/payments/")
            self.assertEqual(response.status_code, 200)
            row = next(
                item for item in response.json()["bookings"] if item["id"] == booking.id
            )
            self.assertEqual(row["payment_status"], payment_status)
            self.assertEqual(row["can_pay"], can_pay)
            schedule.refresh_from_db()
            self.assertEqual(schedule.status, schedule_status)
            booking.refresh_from_db()
            self.assertEqual(booking.status, "approved")

        with patch("django.utils.timezone.localdate", return_value=date(2026, 12, 5)):
            response = self.client.get("/api/payments/")
        row = next(item for item in response.json()["bookings"] if item["id"] == booking.id)
        self.assertEqual(row["payment_status"], "expired_unpaid")
        self.assertFalse(row["can_pay"])
        booking.refresh_from_db()
        schedule.refresh_from_db()
        self.room.refresh_from_db()
        self.assertEqual(booking.status, "expired")
        self.assertEqual(booking.cancellation_reason, "unpaid_payment_deadline")
        self.assertEqual(schedule.status, "overdue")
        self.assertEqual(self.room.status, "available")

    def test_expired_booking_releases_room_and_blocks_late_payment(self):
        move_in = date(2026, 12, 4)
        booking = Booking.objects.create(
            accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=move_in, rental_end=move_in + timedelta(days=30),
            rental_total_amount=Decimal("500"), status="awaiting_payment",
        )
        self.room.status = "occupied"
        self.room.save(update_fields=["status"])
        PaymentSchedule.objects.create(
            booking=booking, amount_due=Decimal("500"), due_date=move_in
        )
        with patch("django.utils.timezone.localdate", return_value=move_in + timedelta(days=1)):
            self.client.force_login(self.seeker)
            response = self.client.get("/api/payments/")
            late_cash = self.post_json(
                f"/api/payments/bookings/{booking.id}/cash/", {}
            )
        row = next(item for item in response.json()["bookings"] if item["id"] == booking.id)
        booking.refresh_from_db()
        self.room.refresh_from_db()
        self.assertEqual(booking.status, "expired")
        self.assertEqual(self.room.status, "available")
        self.assertTrue(row["expired_unpaid"])
        self.assertEqual(row["payment_status"], "expired_unpaid")
        self.assertFalse(Payment.objects.filter(booking=booking).exists())
        self.assertGreaterEqual(late_cash.status_code, 409)
        self.assertTrue(
            Notification.objects.filter(
                user=self.seeker, event_key=f"booking-expired:{booking.id}:user:{self.seeker.id}"
            ).exists()
        )
        self.assertTrue(
            Notification.objects.filter(
                user=self.owner, event_key=f"booking-expired:{booking.id}:user:{self.owner.id}"
            ).exists()
        )

    def test_cash_settlement_updates_balances_and_audit_trail(self):
        today = date(2026, 12, 4)
        payment_date = date(2026, 12, 4)
        booking = Booking.objects.create(
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.seeker,
            move_in=date(2026, 12, 4),
            rental_end=date(2027, 12, 4),
            rental_total_amount=Decimal("500"),
            status="awaiting_payment",
        )
        self.room.status = "occupied"
        self.room.save(update_fields=["status"])
        schedule = PaymentSchedule.objects.create(
            booking=booking,
            amount_due=Decimal("500"),
            due_date=date(2026, 12, 4),
        )

        with patch("django.utils.timezone.localdate", return_value=today):
            self.client.force_login(self.seeker)
            created = self.post_json(f"/api/payments/bookings/{booking.id}/cash/", {})
            self.assertEqual(created.status_code, 201, created.content)
            payment = Payment.objects.get(schedule=schedule)
            self.assertEqual(payment.status, "pending")
            self.assertFalse(PaymentReceipt.objects.filter(payment=payment).exists())

            seeker_data = self.client.get("/api/payments/").json()
            self.assertEqual(seeker_data["bookings"][0]["payment_status"], "due")
            self.assertEqual(seeker_data["payments"][0]["due_status"], "due")
            self.assertEqual(seeker_data["payments"][0]["balance"], "500.00")

            self.client.force_login(self.owner)
            team_response = self.client.get("/api/dashboard/payments/")
            self.assertEqual(team_response.status_code, 200)
            team_data = team_response.json()
            self.assertEqual(team_data["totals"]["overdue_amount"], "0")
            self.assertEqual(team_data["totals"]["overdue"], 0)
            self.assertEqual(team_data["overdue_schedules"], [])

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
            self.assertEqual(booking.status, "active")
            self.assertTrue(booking.activated_at)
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



    def test_staff_and_owner_records_are_scoped_to_assigned_properties(self):
        other_owner = User.objects.create_user(
            "other-owner@example.test", "Other Owner", "password-123", role="owner"
        )
        other_property = Accommodation.objects.create(
            owner=other_owner,
            name="Other Property",
            type="Boarding house",
            city="Minglanilla",
            price=4000,
            lat=10.27,
            lng=123.80,
            approval_status="approved",
        )
        own_booking = Booking.objects.create(
            accommodation=self.accommodation,
            room=self.room,
            seeker=self.seeker,
            move_in=date.today(),
            rental_total_amount=Decimal("500"),
            status="pending",
        )
        other_booking = Booking.objects.create(
            accommodation=other_property,
            seeker=self.seeker,
            move_in=date.today(),
            rental_total_amount=Decimal("700"),
            status="pending",
        )
        own_schedule = PaymentSchedule.objects.create(
            booking=own_booking, amount_due=Decimal("500"), due_date=date.today()
        )
        other_schedule = PaymentSchedule.objects.create(
            booking=other_booking, amount_due=Decimal("700"), due_date=date.today()
        )
        own_payment = Payment.objects.create(
            booking=own_booking, schedule=own_schedule, tenant=self.seeker,
            amount=Decimal("500"), method="cash", reference_number="SCOPED-OWN",
            idempotency_key="scoped-own",
        )
        other_payment = Payment.objects.create(
            booking=other_booking, schedule=other_schedule, tenant=self.seeker,
            amount=Decimal("700"), method="cash", reference_number="SCOPED-OTHER",
            idempotency_key="scoped-other",
        )

        assignment = StaffAssignment.objects.get(
            staff=self.staff, accommodation=self.accommodation
        )
        StaffPermission.objects.get_or_create(
            assignment=assignment, code="confirm_cash_payments"
        )
        self.client.force_login(self.staff)
        requests_data = self.client.get("/api/dashboard/requests/").json()
        self.assertEqual([item["id"] for item in requests_data["bookings"]], [own_booking.id])
        payments_data = self.client.get("/api/dashboard/payments/").json()
        self.assertEqual(
            [item["reference_number"] for item in payments_data["payments"]], ["SCOPED-OWN"]
        )
        self.assertEqual(
            [item["id"] for item in payments_data["properties"]], [self.accommodation.id]
        )
        self.assertEqual(payments_data["counts"]["all"], 1)
        self.assertEqual(self.client.get(f"/api/payments/{other_payment.id}/").status_code, 403)

        self.client.force_login(self.owner)
        self.assertEqual(
            [item["id"] for item in self.client.get("/api/dashboard/requests/").json()["bookings"]],
            [own_booking.id],
        )
        self.assertEqual(
            [item["id"] for item in self.client.get("/api/dashboard/payments/").json()["payments"]],
            [own_payment.id],
        )
        self.assertEqual(self.client.get(f"/api/payments/{other_payment.id}/").status_code, 403)



    def test_staff_permissions_do_not_leak_across_properties(self):
        other = Accommodation.objects.create(
            owner=self.owner, name="Second House", type="Boarding house",
            city="Minglanilla", price=4000, lat=10.27, lng=123.80,
            approval_status="approved",
        )
        other_room = Room.objects.create(accommodation=other, label="Room 2", price=4000)
        StaffAssignment.objects.create(staff=self.staff, accommodation=other)
        own_booking = Booking.objects.create(
            accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today() + timedelta(days=10),
            rental_total_amount=Decimal("500"),
        )
        other_booking = Booking.objects.create(
            accommodation=other, room=other_room, seeker=self.seeker,
            move_in=date.today() + timedelta(days=10),
            rental_total_amount=Decimal("4000"),
        )
        schedule = PaymentSchedule.objects.create(
            booking=other_booking, amount_due=Decimal("4000"), due_date=date.today()
        )
        Payment.objects.create(
            booking=other_booking, schedule=schedule, tenant=self.seeker,
            amount=Decimal("4000"), method="cash", reference_number="OTHER-PROPERTY-CASH",
            idempotency_key="other-property-cash",
        )
        assignment = StaffAssignment.objects.get(
            staff=self.staff, accommodation=self.accommodation
        )
        StaffPermission.objects.get_or_create(
            assignment=assignment, code="confirm_cash_payments"
        )

        self.client.force_login(self.staff)
        requests_data = self.client.get("/api/dashboard/requests/").json()
        self.assertEqual(
            [item["id"] for item in requests_data["bookings"]], [own_booking.id]
        )
        denied = self.post_json(
            "/api/dashboard/requests/",
            {"kind": "booking", "id": other_booking.id, "status": "approved"},
        )
        self.assertEqual(denied.status_code, 404)
        other_booking.refresh_from_db()
        self.assertEqual(other_booking.status, "pending")

        # Cash permission exists only for the first property, so the second
        # property's payment never appears and cannot be confirmed.
        payments_data = self.client.get("/api/dashboard/payments/").json()
        self.assertNotIn(
            "OTHER-PROPERTY-CASH",
            [item["reference_number"] for item in payments_data["payments"]],
        )
        self.assertNotIn(
            other.id, [item["id"] for item in payments_data["properties"]]
        )
        other_payment = Payment.objects.get(reference_number="OTHER-PROPERTY-CASH")
        self.assertEqual(
            self.post_json(
                f"/api/payments/{other_payment.id}/cash-confirm/",
                {"amount_received": "4000.00", "payment_date": date.today().isoformat()},
            ).status_code,
            403,
        )

    def test_staff_without_optional_permissions_can_still_view_assigned_accommodations(self):
        StaffPermission.objects.filter(assignment__staff=self.staff).delete()
        self.client.force_login(self.staff)

        dashboard = self.client.get("/api/dashboard/")
        self.assertEqual(dashboard.status_code, 200)
        self.assertEqual(
            [item["id"] for item in dashboard.json()["accommodations"]],
            [self.accommodation.id],
        )
        self.assertEqual(
            dashboard.json()["user"]["staff_permissions"],
            {"accommodations": True, "requests": False, "payments": False},
        )
        self.assertEqual(
            self.client.get(
                f"/api/dashboard/accommodations/{self.accommodation.id}/"
            ).status_code,
            200,
        )
        self.assertEqual(self.client.get("/api/dashboard/requests/").status_code, 403)
        self.assertEqual(self.client.get("/api/dashboard/payments/").status_code, 403)

    def test_revoking_a_permission_blocks_subsequent_requests_immediately(self):
        self.client.force_login(self.staff)
        self.assertEqual(self.client.get("/api/dashboard/requests/").status_code, 200)
        StaffPermission.objects.filter(
            assignment__staff=self.staff, code="manage_requests"
        ).delete()
        self.assertEqual(self.client.get("/api/dashboard/requests/").status_code, 403)
        StaffPermission.objects.create(
            assignment=StaffAssignment.objects.get(
                staff=self.staff, accommodation=self.accommodation
            ),
            code="manage_requests",
        )
        self.assertEqual(self.client.get("/api/dashboard/requests/").status_code, 200)

    def test_removing_staff_assignment_removes_property_access(self):
        self.client.force_login(self.staff)
        detail_url = f"/api/dashboard/accommodations/{self.accommodation.id}/"
        self.assertEqual(self.client.get(detail_url).status_code, 200)
        StaffAssignment.objects.filter(staff=self.staff).delete()
        self.assertEqual(self.client.get(detail_url).status_code, 403)
        self.assertEqual(
            self.client.get("/api/dashboard/").json()["accommodations"], []
        )

    def test_staff_cannot_mark_online_payment_as_paid(self):
        booking = Booking.objects.create(
            accommodation=self.accommodation, room=self.room, seeker=self.seeker,
            move_in=date.today(), rental_end=date.today() + timedelta(days=30),
            rental_total_amount=Decimal("500"), status="approved",
        )
        schedule = PaymentSchedule.objects.create(
            booking=booking, amount_due=Decimal("500"), due_date=date.today()
        )
        payment = Payment.objects.create(
            booking=booking, schedule=schedule, tenant=self.seeker,
            amount=Decimal("500"), method="xendit", status="pending",
            reference_number="XENDIT-PENDING", idempotency_key="xendit-pending",
        )
        assignment = StaffAssignment.objects.get(
            staff=self.staff, accommodation=self.accommodation
        )
        StaffPermission.objects.get_or_create(
            assignment=assignment, code="confirm_cash_payments"
        )
        self.client.force_login(self.staff)
        response = self.post_json(
            f"/api/payments/{payment.id}/cash-confirm/",
            {"amount_received": "500.00", "payment_date": date.today().isoformat()},
        )
        self.assertIn(response.status_code, (403, 404))
        payment.refresh_from_db()
        self.assertEqual(payment.status, "pending")

    def test_mutation_requires_csrf_token(self):
        client = Client(enforce_csrf_checks=True)
        response = client.post(
            "/api/auth/login/",
            data=json.dumps({"email": "nobody@example.test", "password": "no-password"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)


