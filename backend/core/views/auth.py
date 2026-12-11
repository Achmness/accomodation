from .common import *

@ensure_csrf_cookie
@require_http_methods(["GET"])
def csrf(request):
    return JsonResponse({"csrfToken": get_token(request)})


@require_http_methods(["GET"])
def current_user(request):
    return JsonResponse({"user": user_data(request.user)})


@require_http_methods(["GET"])
def demo_accounts(request):
    if not settings.DEBUG:
        return JsonResponse({"accounts": []})

    accounts = [
        {
            "role": demo["label"],
            "email": demo["email"],
            "password": demo["password"],
        }
        for demo in DEMO_ACCOUNTS
    ]
    return JsonResponse({"accounts": accounts})


@require_http_methods(["POST"])
def login_view(request):
    body = request_data(request)
    if body is None:
        return error("Invalid JSON request.")
    email = str(body.get("email", "")).strip().lower()
    password = body.get("password", "")
    if not isinstance(password, str):
        return error("Wrong email or password.", 400)

    # Development convenience: the selectable demo accounts can repair
    # themselves on first use. This branch is unreachable when DEBUG=False.
    if settings.DEBUG:
        demo = next(
            (account for account in DEMO_ACCOUNTS if account["email"] == email and account["password"] == password),
            None,
        )
        if demo:
            user, _created = User.objects.get_or_create(
                email=demo["email"],
                defaults={"name": demo["label"], "role": demo["role"]},
            )
            user.name = demo["label"]
            user.role = demo["role"]
            user.is_active = True
            user.account_status = "active"
            if demo["role"] == "owner":
                user.owner_application_status = "approved"
            user.set_password(demo["password"])
            user.save(update_fields=(
                "name", "role", "is_active", "account_status", "owner_application_status", "password"
            ))
    user = authenticate(request, username=email, password=password)
    if not user:
        candidate = User.objects.filter(email__iexact=email).first()
        if candidate and isinstance(password, str):
            valid_password = (
                verify_legacy_password(candidate.password, password)
                if candidate.password.startswith(("scrypt:", "pbkdf2:"))
                else candidate.has_usable_password() and candidate.check_password(password)
            )
            if valid_password and account_status_for_user(candidate) != "active":
                return error(account_status_message(candidate), 403)
        return error("Wrong email or password.", 400)
    if user.role == "owner" and user.owner_application_status != "approved":
        return JsonResponse(
            {
                "error": owner_application_message(user),
                "owner_application_status": user.owner_application_status,
                "owner_rejection_reason": user.owner_rejection_reason,
                "user": user_data(user),
            },
            status=403,
        )
    auth_login(request, user)
    return JsonResponse({"user": user_data(user)})


@require_http_methods(["POST"])
def logout_view(request):
    auth_logout(request)
    return JsonResponse({"ok": True})


@require_http_methods(["POST"])
def register(request):
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    name = str(body.get("name", "")).strip()[:80]
    email = normalize_email(body.get("email", ""))
    email_error = email_validation_error(email)
    password = body.get("password", "")
    if not name:
        return error("Enter your name and a valid email.")
    if email_error:
        return error(email_error)
    if not isinstance(password, str) or len(password) < 8 or password != body.get("confirm"):
        return error("Password must be at least 8 characters and match the confirmation.")
    if email_is_registered(email):
        return error("That email is already registered.")
    # Registration always creates a Seeker. Any request-supplied role is
    # ignored; ownership is granted only through an approved application.
    user = User.objects.create_user(
        email=email,
        name=name,
        password=password,
        role="seeker",
        owner_application_status="not_applied",
    )
    auth_login(request, user)
    return JsonResponse({"user": user_data(user)}, status=201)


@require_http_methods(["POST"])
def reapply_owner(request):
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    email = normalize_email(body.get("email", ""))
    password = body.get("password", "")
    confirm = body.get("confirm", "")
    name = str(body.get("name", "")).strip()[:80]
    if not name:
        return error("Enter your full name.")
    if not isinstance(password, str) or len(password) < 8 or password != confirm:
        return error("Password must be at least 8 characters and match the confirmation.")
    user = User.objects.filter(email__iexact=email, role="owner").first()
    if not user or user.owner_application_status != "rejected":
        return error("This owner application is not eligible for resubmission.", 400)
    verified = authenticate(request, username=email, password=password)
    if account_status_for_user(user) != "active" or not verified:
        return error("Wrong email or password.", 400)
    user.name = name
    user.owner_application_status = "pending"
    user.owner_rejection_reason = ""
    user.save(update_fields=["name", "owner_application_status", "owner_rejection_reason"])
    return JsonResponse({"user": user_data(user)})


@require_http_methods(["POST", "PATCH"])
def update_profile(request):
    if not request.user.is_authenticated:
        return error("Sign in to update your profile.", 401)
    body = request_data(request)
    if body is None:
        return error("Invalid request.")
    user = request.user
    name = str(body.get("name", user.name)).strip()[:80]
    email = str(body.get("email", user.email)).strip().lower()
    submitted_phone = str(body.get("phone", user.phone))
    # Keep existing values (including older formatted numbers) compatible when
    # the user leaves the saved number unchanged. New values must be an exact
    # Philippine mobile format and are stored in canonical international form.
    if submitted_phone == user.phone:
        phone = user.phone
    elif not submitted_phone and user.phone:
        return error("Enter a valid Philippine mobile number (09XXXXXXXXX, +639XXXXXXXXX, or 639XXXXXXXXX).")
    elif not submitted_phone:
        phone = ""
    elif re.fullmatch(r"09\d{9}", submitted_phone):
        phone = f"+63{submitted_phone[1:]}"
    elif re.fullmatch(r"\+639\d{9}", submitted_phone):
        phone = submitted_phone
    elif re.fullmatch(r"639\d{9}", submitted_phone):
        phone = f"+{submitted_phone}"
    else:
        return error("Enter a valid Philippine mobile number (09XXXXXXXXX, +639XXXXXXXXX, or 639XXXXXXXXX).")
    if not name or not EMAIL_RE.match(email):
        return error("Enter your name and a valid email.")
    if email != user.email:
        return error("Email changes require confirmation. Request a verification link first.")
    if User.objects.exclude(pk=user.pk).filter(email=email).exists():
        return error("That email is already registered.")
    avatar_file = request.FILES.get("avatar")
    previous_avatar = user.avatar
    newly_saved_avatar = ""
    if avatar_file:
        size_error = image_size_error(avatar_file)
        if size_error:
            return error(size_error)
        suffix = Path(avatar_file.name).suffix.lower()
        if suffix not in (".png", ".jpg", ".jpeg", ".webp", ".gif"):
            return error("Choose a PNG, JPG, WEBP, or GIF image.")
        content_type = getattr(avatar_file, "content_type", "")
        if content_type and content_type not in ("image/png", "image/jpeg", "image/webp", "image/gif"):
            return error("Choose a PNG, JPG, WEBP, or GIF image.")
        image_header = avatar_file.read(12)
        avatar_file.seek(0)
        valid_signatures = {
            ".png": image_header.startswith(b"\x89PNG\r\n\x1a\n"),
            ".jpg": image_header.startswith(b"\xff\xd8\xff"),
            ".jpeg": image_header.startswith(b"\xff\xd8\xff"),
            ".webp": image_header.startswith(b"RIFF") and image_header[8:12] == b"WEBP",
            ".gif": image_header.startswith((b"GIF87a", b"GIF89a")),
        }
        if not valid_signatures.get(suffix, False):
            return error("The selected file is not a valid PNG, JPG, WEBP, or GIF image.")
        newly_saved_avatar = default_storage.save(
            f"avatars/{secrets.token_hex(12)}{suffix}", avatar_file
        )
        user.avatar = newly_saved_avatar
    remove_avatar = str(body.get("remove_avatar", "")).lower() in ("1", "true", "yes", "on")
    if remove_avatar and not avatar_file:
        user.avatar = ""
    user.name = name
    user.email = email
    user.phone = phone
    try:
        user.save(update_fields=["name", "email", "phone", "avatar"])
    except Exception:
        if newly_saved_avatar:
            default_storage.delete(newly_saved_avatar)
        raise
    if previous_avatar and previous_avatar != user.avatar:
        default_storage.delete(previous_avatar)
    return JsonResponse({"user": user_data(user)})


def _email_confirmation_delivery_ready():
    if settings.EMAIL_BACKEND == "django.core.mail.backends.console.EmailBackend":
        return settings.DEBUG and bool(settings.DEFAULT_FROM_EMAIL)
    if not settings.DEFAULT_FROM_EMAIL:
        return False
    if settings.EMAIL_BACKEND == "django.core.mail.backends.smtp.EmailBackend":
        return bool(settings.EMAIL_HOST and settings.EMAIL_PORT)
    return True


@require_http_methods(["POST"])
def request_email_change(request):
    if not request.user.is_authenticated:
        return error("Sign in to change your email.", 401)
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    new_email = normalize_email(body.get("email", ""))
    email_error = email_validation_error(new_email)
    if len(new_email) > 254 or email_error:
        return error(email_error or "Enter a valid email address.")
    if new_email == request.user.email:
        return error("That is already your current email address.")
    if User.objects.filter(email__iexact=new_email).exclude(pk=request.user.pk).exists():
        return error("That email is already registered.")
    if not _email_confirmation_delivery_ready():
        return error("Email verification is not configured. Contact the site administrator.", 503)

    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    expires_at = timezone.now() + timedelta(minutes=30)
    with transaction.atomic():
        EmailChangeRequest.objects.filter(
            user=request.user, confirmed_at__isnull=True
        ).delete()
        change_request = EmailChangeRequest.objects.create(
            user=request.user,
            new_email=new_email,
            token_hash=token_hash,
            expires_at=expires_at,
        )

    confirmation_url = (
        f"{settings.APP_BASE_URL.rstrip('/')}/email-change/confirm/#token={token}"
    )
    message = (
        f"Confirm your MinglaRent email change to {new_email} by opening this link:\n\n"
        f"{confirmation_url}\n\n"
        "This link expires in 30 minutes. Your current login email will remain unchanged "
        "unless you confirm this request. If you did not request this change, ignore this message."
    )
    try:
        sent_count = send_mail(
            "Confirm your MinglaRent email change",
            message,
            settings.DEFAULT_FROM_EMAIL,
            [new_email],
            fail_silently=False,
        )
        if sent_count != 1:
            raise RuntimeError("Email backend did not accept the confirmation message.")
    except Exception:
        change_request.delete()
        return error("We could not send the verification email. Check the email service configuration and try again.", 503)

    return JsonResponse({
        "message": "A verification link was sent to the new email address. Your current email remains active until you confirm it."
    }, status=202)


@require_http_methods(["POST"])
def confirm_email_change(request):
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    token = body.get("token", "")
    if not isinstance(token, str) or not token:
        return error("The email confirmation link is invalid or expired.")
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = timezone.now()
    try:
        with transaction.atomic():
            change_request = EmailChangeRequest.objects.select_for_update().get(
                token_hash=token_hash,
                confirmed_at__isnull=True,
                expires_at__gt=now,
            )
            user = User.objects.select_for_update().get(pk=change_request.user_id)
            if User.objects.filter(email__iexact=change_request.new_email).exclude(pk=user.pk).exists():
                return error("That email address is now registered to another account. Request a new link.")
            user.email = change_request.new_email
            user.save(update_fields=["email"])
            change_request.confirmed_at = now
            change_request.save(update_fields=["confirmed_at"])
            EmailChangeRequest.objects.filter(
                user=user, confirmed_at__isnull=True
            ).exclude(pk=change_request.pk).delete()
    except EmailChangeRequest.DoesNotExist:
        return error("The email confirmation link is invalid or expired.")
    except IntegrityError:
        return error("That email address is now registered to another account. Request a new link.")
    return JsonResponse({
        "message": "Your email has been verified and updated.",
        "email": user.email,
    })


@require_http_methods(["POST"])
def change_password(request):
    if not request.user.is_authenticated:
        return error("Sign in to change your password.", 401)
    body = json_body(request)
    if body is None:
        return error("Invalid JSON request.")
    current = body.get("current_password", "")
    new = body.get("new_password", "")
    confirm = body.get("confirm_password", "")
    if not request.user.check_password(current):
        return error("Your current password is incorrect.")
    if not isinstance(new, str) or len(new) < 8:
        return error("Your new password must be at least 8 characters.")
    if new != confirm:
        return error("The new password and confirmation do not match.")
    if new == current:
        return error("Choose a password different from your current one.")
    request.user.set_password(new)
    request.user.save(update_fields=["password"])
    update_session_auth_hash(request, request.user)
    return JsonResponse({"ok": True})

