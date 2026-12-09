"""Account status, email validation, and demo account coverage."""

from .common import *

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
        from ..demo_accounts import DEMO_ACCOUNTS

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


class OwnerApplicationTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            "application-admin@example.test", "Application Admin", "password-123", role="admin"
        )
        self.client.force_login(self.admin)

    def register_owner(self, email="owner-application@example.test", name="New Owner"):
        return self.client.post(
            "/api/auth/register/",
            data=json.dumps({
                "name": name,
                "email": email,
                "password": "password-123",
                "confirm": "password-123",
                "role": "owner",
            }),
            content_type="application/json",
        )

    def test_owner_registration_is_pending_and_seeker_registration_remains_active(self):
        owner_response = self.register_owner()
        self.assertEqual(owner_response.status_code, 201, owner_response.content)
        owner = User.objects.get(email="owner-application@example.test")
        self.assertEqual(owner.owner_application_status, "pending")
        self.assertEqual(owner_response.json()["user"]["owner_application_status"], "pending")

        seeker_response = self.client.post(
            "/api/auth/register/",
            data=json.dumps({
                "name": "New Seeker",
                "email": "new-seeker@example.test",
                "password": "password-123",
                "confirm": "password-123",
                "role": "seeker",
            }),
            content_type="application/json",
        )
        self.assertEqual(seeker_response.status_code, 201, seeker_response.content)
        self.assertEqual(
            User.objects.get(email="new-seeker@example.test").owner_application_status,
            "approved",
        )

    def test_pending_owner_can_verify_credentials_but_cannot_use_owner_apis(self):
        self.register_owner()
        self.client.logout()
        login = self.client.post(
            "/api/auth/login/",
            data=json.dumps({
                "email": "owner-application@example.test",
                "password": "password-123",
            }),
            content_type="application/json",
        )
        self.assertEqual(login.status_code, 403)
        self.assertEqual(login.json()["owner_application_status"], "pending")
        self.assertIn("under review", login.json()["error"])
        self.assertNotIn("_auth_user_id", self.client.session)

        owner = User.objects.get(email="owner-application@example.test")
        self.client.force_login(owner)
        blocked = self.client.get("/api/dashboard/")
        self.assertEqual(blocked.status_code, 403)
        self.assertEqual(blocked.json()["owner_application_status"], "pending")

    def test_admin_can_reject_and_rejected_owner_can_resubmit(self):
        self.register_owner()
        owner = User.objects.get(email="owner-application@example.test")
        rejected = self.client.patch(
            "/api/dashboard/users/",
            data=json.dumps({
                "id": owner.id,
                "owner_application_action": "reject",
                "rejection_reason": "Please provide a clearer owner profile.",
            }),
            content_type="application/json",
        )
        self.assertEqual(rejected.status_code, 200, rejected.content)
        owner.refresh_from_db()
        self.assertEqual(owner.owner_application_status, "rejected")
        self.assertEqual(owner.owner_rejection_reason, "Please provide a clearer owner profile.")

        self.client.logout()
        login = self.client.post(
            "/api/auth/login/",
            data=json.dumps({
                "email": owner.email,
                "password": "password-123",
            }),
            content_type="application/json",
        )
        self.assertEqual(login.status_code, 403)
        self.assertEqual(login.json()["owner_rejection_reason"], owner.owner_rejection_reason)

        resubmitted = self.client.post(
            "/api/auth/owner/reapply/",
            data=json.dumps({
                "name": "Updated Owner Name",
                "email": owner.email,
                "password": "password-123",
                "confirm": "password-123",
            }),
            content_type="application/json",
        )
        self.assertEqual(resubmitted.status_code, 200, resubmitted.content)
        owner.refresh_from_db()
        self.assertEqual(owner.name, "Updated Owner Name")
        self.assertEqual(owner.owner_application_status, "pending")
        self.assertEqual(owner.owner_rejection_reason, "")
        self.assertEqual(User.objects.filter(email=owner.email).count(), 1)

    def test_admin_approval_is_separate_from_account_status_and_non_admin_is_blocked(self):
        self.register_owner()
        owner = User.objects.get(email="owner-application@example.test")
        non_admin = User.objects.create_user(
            "application-seeker@example.test", "Application Seeker", "password-123", role="seeker"
        )
        self.client.force_login(non_admin)
        forbidden = self.client.patch(
            "/api/dashboard/users/",
            data=json.dumps({"id": owner.id, "owner_application_action": "approve"}),
            content_type="application/json",
        )
        self.assertEqual(forbidden.status_code, 403)

        self.client.force_login(self.admin)
        approved = self.client.patch(
            "/api/dashboard/users/",
            data=json.dumps({"id": owner.id, "owner_application_action": "approve"}),
            content_type="application/json",
        )
        self.assertEqual(approved.status_code, 200, approved.content)
        owner.refresh_from_db()
        self.assertEqual(owner.owner_application_status, "approved")
        self.assertEqual(owner.account_status, "active")
        self.client.logout()
        login = self.client.post(
            "/api/auth/login/",
            data=json.dumps({"email": owner.email, "password": "password-123"}),
            content_type="application/json",
        )
        self.assertEqual(login.status_code, 200, login.content)
        self.assertEqual(login.json()["user"]["owner_application_status"], "approved")

    def test_role_change_to_owner_requires_application_review(self):
        seeker = User.objects.create_user(
            "role-change-seeker@example.test", "Role Change Seeker", "password-123", role="seeker"
        )
        changed = self.client.patch(
            "/api/dashboard/users/",
            data=json.dumps({"id": seeker.id, "role": "owner"}),
            content_type="application/json",
        )
        self.assertEqual(changed.status_code, 200, changed.content)
        seeker.refresh_from_db()
        self.assertEqual(seeker.role, "owner")
        self.assertEqual(seeker.owner_application_status, "pending")




