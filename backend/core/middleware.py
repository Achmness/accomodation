from django.contrib.auth import SESSION_KEY
from django.http import JsonResponse

from .account_status import account_status_for_user, account_status_message
from .models import User


class AccountStatusMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path.startswith("/api/") and request.path not in {
            "/api/auth/login/",
            "/api/auth/demo-accounts/",
            "/api/auth/logout/",
            "/api/auth/email-verification/resend/",
            "/api/auth/email-verification/verify/",
            "/api/auth/email-verification/verify-code/",
            "/api/auth/password-reset/request/",
            "/api/auth/password-reset/confirm/",
            "/api/auth/owner/reapply/",
            "/api/csrf/",
            "/api/webhooks/maya/",
            "/api/webhooks/xendit/",
        }:
            user = request.user if request.user.is_authenticated else None
            if user is None:
                session_user_id = request.session.get(SESSION_KEY)
                if session_user_id:
                    user = User.objects.filter(pk=session_user_id).first()
            if user and account_status_for_user(user) != "active":
                return JsonResponse(
                    {
                        "error": account_status_message(user),
                        "account_status": account_status_for_user(user),
                    },
                    status=403,
                )
            if user and not user.email_verified:
                return JsonResponse({
                    "error": "Verify your email address before using this MinglaRent feature.",
                    "code": "EMAIL_NOT_VERIFIED",
                }, status=403)
            if (
                user
                and user.role == "owner"
                and user.owner_application_status != "approved"
            ):
                from .account_status import owner_application_message
                return JsonResponse(
                    {
                        "error": owner_application_message(user),
                        "owner_application_status": user.owner_application_status,
                        "owner_rejection_reason": user.owner_rejection_reason,
                    },
                    status=403,
                )
        return self.get_response(request)
