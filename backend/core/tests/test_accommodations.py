"""Accommodation approval and management coverage."""

from .common import *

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
            {
                "label": "Room A",
                "price": 4500,
                "max_occupants": 1,
                "room_type": "single",
                "floor": "ground",
                "cr_type": "private",
                "electricity_billing": "included",
                "water_billing": "included",
            },
        )
        self.assertEqual(room.status_code, 201, room.content)

    def test_add_room_rejects_blank_required_fields_and_nonpositive_price(self):
        self.client.force_login(self.owner)
        endpoint = f"/api/dashboard/accommodations/{self.property.id}/rooms/"
        blank = self.post_json(endpoint, {"label": "   ", "max_occupants": "   ", "price": "0"})
        self.assertEqual(blank.status_code, 400, blank.content)
        self.assertIn("label", blank.json()["fields"])
        self.assertIn("max_occupants", blank.json()["fields"])
        self.assertIn("price", blank.json()["fields"])
        self.assertFalse(Room.objects.filter(accommodation=self.property).exists())

        missing_choices = self.post_json(
            endpoint,
            {"label": "Room C", "max_occupants": 1, "price": 4500},
        )
        self.assertEqual(missing_choices.status_code, 400, missing_choices.content)
        self.assertEqual(missing_choices.json()["fields"]["room_type"], "Choose a room type or setup.")

        invalid_choices = self.post_json(
            endpoint,
            {
                "label": "Room C",
                "max_occupants": 1,
                "price": 4500,
                "room_type": "single",
                "floor": "not_specified",
                "cr_type": "private",
            },
        )
        self.assertEqual(invalid_choices.status_code, 400, invalid_choices.content)
        self.assertIn("floor", invalid_choices.json()["fields"])

        invalid_capacity = self.post_json(
            endpoint, {"label": "Room B", "max_occupants": 31, "price": 4500}
        )
        self.assertEqual(invalid_capacity.status_code, 400, invalid_capacity.content)
        self.assertIn("max_occupants", invalid_capacity.json()["fields"])
        self.assertFalse(Room.objects.filter(accommodation=self.property).exists())

        valid = self.post_json(
            endpoint,
            {
                "label": "Room B",
                "max_occupants": 2,
                "price": 4500,
                "room_type": "single",
                "floor": "ground",
                "cr_type": "private",
                "electricity_billing": "included",
                "water_billing": "included",
            },
        )
        self.assertEqual(valid.status_code, 201, valid.content)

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

    def test_property_removal_is_requested_and_preserves_records(self):
        self.property.approval_status = "approved"
        self.property.save(update_fields=["approval_status"])
        booking = Booking.objects.create(
            accommodation=self.property,
            seeker=self.seeker,
            move_in=date.today(),
            rental_end=date.today() + timedelta(days=30),
            rental_total_amount=Decimal("4500"),
            status="approved",
        )
        self.client.force_login(self.owner)
        submitted = self.post_json(
            "/api/dashboard/property-requests/",
            {
                "kind": "removal",
                "accommodation_id": self.property.id,
                "reason": "renovation",
                "explanation": "Repainting the whole unit.",
            },
        )
        self.assertEqual(submitted.status_code, 201, submitted.content)
        request_id = submitted.json()["request"]["id"]
        self.assertTrue(
            PropertyRemovalRequest.objects.filter(pk=request_id, status="pending").exists()
        )
        owner_dashboard = self.client.get("/api/dashboard/")
        self.assertEqual(owner_dashboard.status_code, 200)
        owner_property = next(
            row for row in owner_dashboard.json()["accommodations"] if row["id"] == self.property.id
        )
        self.assertEqual(owner_property["listing_status"]["status"], "removal_requested")
        self.assertIn("Repainting", owner_property["listing_status"]["reason"])

        self.client.force_login(self.admin)
        blocked = self.post_json(
            "/api/dashboard/property-requests/",
            {"kind": "removal", "id": request_id, "action": "approve"},
        )
        self.assertEqual(blocked.status_code, 409, blocked.content)
        self.assertEqual(blocked.json()["eligibility"]["reserved_bookings"], 1)
        self.property.refresh_from_db()
        self.assertEqual(self.property.listing_state, "listed")
        self.assertTrue(Accommodation.objects.filter(pk=self.property.pk).exists())

        booking.status = "cancelled"
        booking.save(update_fields=["status"])
        approved = self.post_json(
            "/api/dashboard/property-requests/",
            {"kind": "removal", "id": request_id, "action": "approve"},
        )
        self.assertEqual(approved.status_code, 200, approved.content)
        self.property.refresh_from_db()
        self.assertEqual(self.property.listing_state, "temporarily_unlisted")
        self.assertTrue(Accommodation.objects.filter(pk=self.property.pk).exists())
        admin_property = next(
            row
            for row in self.client.get("/api/dashboard/").json()["accommodations"]
            if row["id"] == self.property.id
        )
        self.assertEqual(admin_property["listing_status"]["status"], "unlisted_removed")
        self.assertEqual(admin_property["listing_status"]["label"], "Unlisted / Removed")
        self.assertEqual(
            Client().get(f"/api/properties/{self.property.id}/").status_code, 404
        )

        # Reactivation requires an explicit request and Admin approval.
        self.client.force_login(self.owner)
        reactivation = self.post_json(
            "/api/dashboard/property-requests/",
            {
                "kind": "reactivation",
                "accommodation_id": self.property.id,
                "note": "Renovation complete and ready for tenants.",
            },
        )
        self.assertEqual(reactivation.status_code, 201, reactivation.content)
        reactivation_id = reactivation.json()["request"]["id"]
        self.client.force_login(self.owner)
        pending_property = next(
            row
            for row in self.client.get("/api/dashboard/").json()["accommodations"]
            if row["id"] == self.property.id
        )
        self.assertEqual(pending_property["listing_status"]["status"], "pending_review")
        self.client.force_login(self.owner)
        self.assertEqual(
            self.client.delete(
                f"/api/dashboard/accommodations/{self.property.id}/"
            ).status_code,
            405,
        )
        self.client.force_login(self.admin)
        relisted = self.post_json(
            "/api/dashboard/property-requests/",
            {"kind": "reactivation", "id": reactivation_id, "action": "approve"},
        )
        self.assertEqual(relisted.status_code, 200, relisted.content)
        self.property.refresh_from_db()
        self.assertEqual(self.property.listing_state, "listed")
        self.assertEqual(self.property.approval_status, "approved")
        self.assertEqual(
            Client().get(f"/api/properties/{self.property.id}/").status_code, 200
        )




