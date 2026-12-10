"""Identity verification, owner application, and property governance coverage."""

import json
from datetime import date, timedelta
from decimal import Decimal

from django.test import Client

from .common import *  # noqa: F401,F403 - shared test imports/models


def pdf(name="document.pdf"):
    return SimpleUploadedFile(  # noqa: F405
        name,
        b"%PDF-1.4\n1 0 obj <<>> endobj\ntrailer<<>>\n%%EOF",
        content_type="application/pdf",
    )


class VerificationWorkflowTests(TestCase):  # noqa: F405
    def setUp(self):
        self.admin = User.objects.create_user(  # noqa: F405
            "verify-admin@example.test", "Verify Admin", "password-123", role="admin"
        )
        self.owner = User.objects.create_user(  # noqa: F405
            "verify-owner@example.test", "Verify Owner", "password-123", role="owner"
        )
        self.staff = User.objects.create_user(  # noqa: F405
            "verify-staff@example.test", "Verify Staff", "password-123", role="staff"
        )
        self.seeker = User.objects.create_user(  # noqa: F405
            "verify-seeker@example.test", "Verify Seeker", "password-123", role="seeker"
        )
        self.accommodation = Accommodation.objects.create(  # noqa: F405
            owner=self.owner,
            name="Verification Stay",
            type="Boarding house",
            city="Minglanilla",
            address="Tulay",
            price=5000,
            max_occupants=4,
            lat=10.26,
            lng=123.8,
            approval_status="approved",
            status="active",
        )
        self.room = Room.objects.create(  # noqa: F405
            accommodation=self.accommodation, label="Room 1", price=5000, max_occupants=2
        )

    def post_json(self, path, body):
        return self.client.post(
            path, data=json.dumps(body), content_type="application/json"
        )

    def submit_identity(self, user=None):
        user = user or self.seeker
        self.client.force_login(user)
        return self.client.post(
            "/api/seeker/identity-verification/",
            data={
                "id_type": "national_id",
                "consent": "1",
                "document": pdf("identity.pdf"),
            },
        )

    def oversized_pdf(self, name="too-large.pdf"):
        return SimpleUploadedFile(  # noqa: F405
            name,
            b"%PDF-1.4\n" + b"0" * (2 * 1024 * 1024),
            content_type="application/pdf",
        )

    def test_identity_and_owner_documents_reject_files_over_two_megabytes(self):
        self.client.force_login(self.seeker)
        identity = self.client.post(
            "/api/seeker/identity-verification/",
            data={
                "id_type": "national_id",
                "consent": "1",
                "document": self.oversized_pdf("identity-large.pdf"),
            },
        )
        self.assertEqual(identity.status_code, 400)
        self.assertIn("2 MB", identity.json()["error"])
        self.assertFalse(IdentityVerification.objects.filter(user=self.seeker).exists())  # noqa: F405

        exact_identity = SimpleUploadedFile(  # noqa: F405
            "identity-exact.pdf",
            b"%PDF-1.4\n" + b"0" * (2 * 1024 * 1024 - len(b"%PDF-1.4\n")),
            content_type="application/pdf",
        )
        accepted = self.client.post(
            "/api/seeker/identity-verification/",
            data={
                "id_type": "national_id",
                "consent": "1",
                "document": exact_identity,
            },
        )
        self.assertEqual(accepted.status_code, 201, accepted.content)

        owner_application = self.client.post(
            "/api/seeker/owner-application/",
            data={
                "full_name": "Verify Seeker",
                "contact_number": "09171234567",
                "property_name": "Large Proof Stay",
                "property_address": "Tulay, Minglanilla",
                "property_type": "Boarding house",
                "proof_type": "ownership",
                "proof_document": self.oversized_pdf("proof-large.pdf"),
                "id_type": "national_id",
                "id_document": pdf("id-valid.pdf"),
            },
        )
        self.assertEqual(owner_application.status_code, 400)
        self.assertIn("2 MB", owner_application.json()["error"])
        self.assertFalse(OwnerApplication.objects.filter(user=self.seeker).exists())  # noqa: F405

        owner_application = self.client.post(
            "/api/seeker/owner-application/",
            data={
                "full_name": "Verify Seeker",
                "contact_number": "09171234567",
                "property_name": "Large ID Stay",
                "property_address": "Tulay, Minglanilla",
                "property_type": "Boarding house",
                "proof_type": "ownership",
                "proof_document": pdf("proof-valid.pdf"),
                "id_type": "national_id",
                "id_document": self.oversized_pdf("id-large.pdf"),
            },
        )
        self.assertEqual(owner_application.status_code, 400)
        self.assertIn("2 MB", owner_application.json()["error"])
        self.assertFalse(OwnerApplication.objects.filter(user=self.seeker).exists())  # noqa: F405

    def request_booking(self):
        self.client.force_login(self.seeker)
        return self.post_json(
            f"/api/properties/{self.accommodation.id}/bookings/",
            {
                "move_in": (date.today() + timedelta(days=10)).isoformat(),
                "room_id": self.room.id,
                "rental_period": "monthly",
                "rental_duration": 1,
                "guest_count": 1,
            },
        )

    def test_identity_gate_blocks_bookings_until_admin_approves(self):
        blocked = self.request_booking()
        self.assertEqual(blocked.status_code, 403, blocked.content)
        self.assertEqual(blocked.json()["code"], "identity_verification_required")

        submitted = self.submit_identity()
        self.assertEqual(submitted.status_code, 201, submitted.content)
        self.seeker.refresh_from_db()  # noqa: F405
        self.assertEqual(self.seeker.identity_verification_status, "pending")
        self.assertEqual(self.request_booking().status_code, 403)

        verification_id = submitted.json()["verification"]
        self.client.force_login(self.admin)
        pending = self.client.get("/api/dashboard/verifications/?status=pending")
        self.assertEqual(pending.status_code, 200)
        self.assertEqual(pending.json()["verifications"][0]["id"], verification_id)

        approved = self.post_json(
            "/api/dashboard/verifications/",
            {"id": verification_id, "action": "approve"},
        )
        self.assertEqual(approved.status_code, 200, approved.content)
        self.seeker.refresh_from_db()  # noqa: F405
        self.assertEqual(self.seeker.identity_verification_status, "approved")
        self.assertTrue(
            Notification.objects.filter(user=self.seeker, kind="account").exists()  # noqa: F405
        )

        allowed = self.request_booking()
        self.assertEqual(allowed.status_code, 201, allowed.content)

    def test_rejection_reason_is_visible_and_allows_resubmission(self):
        submitted = self.submit_identity()
        verification_id = submitted.json()["verification"]
        self.client.force_login(self.admin)
        rejected = self.post_json(
            "/api/dashboard/verifications/",
            {
                "id": verification_id,
                "action": "reject",
                "rejection_reason": "The ID photo is blurry.",
            },
        )
        self.assertEqual(rejected.status_code, 200, rejected.content)

        self.client.force_login(self.seeker)
        dashboard = self.client.get("/api/seeker/")
        self.assertEqual(dashboard.status_code, 200)
        identity = dashboard.json()["identity_verification"]
        self.assertEqual(identity["status"], "rejected")
        self.assertEqual(identity["rejection_reason"], "The ID photo is blurry.")
        self.assertTrue(identity["can_submit"])
        self.assertFalse(dashboard.json()["can_request_booking"])

        resubmitted = self.submit_identity()
        self.assertEqual(resubmitted.status_code, 201, resubmitted.content)
        self.client.force_login(self.admin)
        latest = self.client.get("/api/dashboard/verifications/").json()["verifications"][0]
        self.assertEqual(latest["status"], "pending")
        self.assertEqual(latest["display_status"], "resubmitted")
        self.assertTrue(latest["is_resubmission"])
        self.assertEqual(
            IdentityVerification.objects.filter(user=self.seeker).count(), 2  # noqa: F405
        )

    def test_identity_documents_are_admin_only_and_access_is_logged(self):
        submitted = self.submit_identity()
        verification_id = submitted.json()["verification"]
        path = f"/api/dashboard/verifications/{verification_id}/document/"

        for actor in (self.seeker, self.owner, self.staff):
            self.client.force_login(actor)
            denied = self.client.get(path)
            self.assertEqual(denied.status_code, 403, actor.email)
        self.assertFalse(DocumentAccessLog.objects.exists())  # noqa: F405

        self.client.force_login(self.admin)
        allowed = self.client.get(path)
        self.assertEqual(allowed.status_code, 200)
        self.assertTrue(
            DocumentAccessLog.objects.filter(  # noqa: F405
                actor=self.admin,
                document_type="seeker_identity",
                document_id=verification_id,
            ).exists()
        )

    def test_owner_application_can_reuse_verified_identity(self):
        highlight = self.submit_identity()
        self.client.force_login(self.admin)
        self.post_json(
            "/api/dashboard/verifications/",
            {"id": highlight.json()["verification"], "action": "approve"},
        )

        self.client.force_login(self.seeker)
        applied = self.client.post(
            "/api/seeker/owner-application/",
            data={
                "full_name": "Verify Seeker",
                "contact_number": "09171234567",
                "property_name": "Seeker Boarding",
                "property_address": "Tulay, Minglanilla",
                "property_type": "Boarding house",
                "proof_type": "ownership",
                "proof_document": pdf("title.pdf"),
            },
        )
        self.assertEqual(applied.status_code, 201, applied.content)
        application = OwnerApplication.objects.get(user=self.seeker)  # noqa: F405
        self.assertTrue(application.id_reused_verified_identity)

        # The applicant may view their own documents; unrelated owners may not.
        self.client.force_login(self.seeker)
        self.assertEqual(
            self.client.get(
                f"/api/dashboard/owner-applications/{application.id}/documents/proof/"
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.get(
                f"/api/dashboard/owner-applications/{application.id}/documents/id/"
            ).status_code,
            403,
        )
        self.client.force_login(self.owner)
        self.assertEqual(
            self.client.get(
                f"/api/dashboard/owner-applications/{application.id}/documents/proof/"
            ).status_code,
            403,
        )

    def test_review_counts_reflect_real_pending_work(self):
        self.submit_identity()
        self.client.force_login(self.seeker)
        self.client.post(
            "/api/seeker/owner-application/",
            data={
                "full_name": "Verify Seeker",
                "contact_number": "09171234567",
                "property_name": "Seeker Boarding",
                "property_address": "Tulay, Minglanilla",
                "proof_type": "ownership",
                "proof_document": pdf("title.pdf"),
                "id_type": "national_id",
                "id_document": pdf("id.pdf"),
            },
        )
        Accommodation.objects.create(  # noqa: F405
            owner=self.owner, name="Pending Listing", city="Minglanilla", price=1000
        )
        PropertyRemovalRequest.objects.create(  # noqa: F405
            accommodation=self.accommodation,
            requested_by=self.owner,
            reason="renovation",
            approval_status_before="approved",
        )
        PropertyReactivationRequest.objects.create(  # noqa: F405
            accommodation=self.accommodation,
            requested_by=self.owner,
            note="Ready again.",
            previous_approval_status="approved",
        )

        self.client.force_login(self.admin)
        dashboard = self.client.get("/api/dashboard/")
        self.assertEqual(dashboard.status_code, 200)
        counts = dashboard.json()["review_counts"]
        self.assertEqual(counts["pending_seeker_verifications"], 1)
        self.assertEqual(counts["pending_owner_applications"], 1)
        self.assertEqual(counts["pending_property_approvals"], 1)
        self.assertEqual(counts["pending_removal_requests"], 1)
        self.assertEqual(counts["pending_reactivation_requests"], 1)

    def test_unlisted_properties_are_hidden_from_public_views(self):
        self.accommodation.listing_state = "temporarily_unlisted"
        self.accommodation.save(update_fields=["listing_state"])
        public = Client()
        self.assertEqual(
            public.get(f"/api/properties/{self.accommodation.id}/").status_code, 404
        )
        results = public.get("/api/properties/")
        self.assertEqual(results.status_code, 200)
        self.assertNotIn(
            self.accommodation.id,
            [item["id"] for item in results.json()["results"]],
        )
        home = public.get("/api/home/")
        self.assertEqual(home.json()["stats"]["listings"], 0)
