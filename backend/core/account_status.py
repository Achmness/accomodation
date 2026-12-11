def account_status_for_user(user):
    if user.account_status in ("suspended", "deactivated"):
        return user.account_status
    return "active" if user.is_active else "deactivated"


def account_status_message(user):
    status = account_status_for_user(user)
    if status == "suspended":
        message = "Your account is suspended and cannot sign in or use MinglaRent."
    else:
        message = "Your account is deactivated and cannot sign in or use MinglaRent."
    if user.status_reason:
        message += f" Reason: {user.status_reason}"
    return message


def owner_application_message(user):
    if user.owner_application_status == "pending":
        return (
            "Your property owner account is currently under review. You will be able "
            "to access your Owner Dashboard once an administrator approves your account."
        )
    message = (
        "Your property owner application was not approved. Please review the reason "
        "below, update your information, and resubmit your application for review."
    )
    if user.owner_rejection_reason:
        message += f" Reason: {user.owner_rejection_reason}"
    return message
