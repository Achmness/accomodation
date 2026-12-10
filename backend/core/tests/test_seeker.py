"""Seeker dashboard and preference coverage."""

from .common import *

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
        self.assertTrue(booking["payment_deadline"])
        self.assertIn(booking["payment_state"], ("unpaid", "processing"))
        self.assertTrue(
            any(item["booking_id"] == self.booking.id for item in data["notifications"])
        )
        legacy = next(
            item
            for item in data["notifications"]
            if item["id"] == f"booking-{self.booking.id}-approved"
        )
        self.assertEqual(legacy["kind"], "booking")
        self.assertEqual(legacy["booking_id"], self.booking.id)
        # The lifecycle adds a deduplicated payment-deadline reminder.
        self.assertTrue(
            any(item["kind"] == "payment" for item in data["notifications"])
        )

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




