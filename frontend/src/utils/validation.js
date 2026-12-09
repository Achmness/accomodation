// Mirrors EMAIL_RE and the Gmail domain check in backend/core/views/common.py so
// client and server agree.
export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const MIN_PASSWORD_LENGTH = 8;

export const EMAIL_FORMAT_ERROR = "Enter a valid email address.";
export const GMAIL_DOMAIN_ERROR =
  "Invalid email domain — Gmail addresses must end in @gmail.com.";

export const normalizeEmail = (value = "") =>
  String(value).trim().toLowerCase();

export const emailValidationError = (value = "") => {
  const email = normalizeEmail(value);
  if (!EMAIL_PATTERN.test(email)) return EMAIL_FORMAT_ERROR;
  const domain = email.slice(email.lastIndexOf("@") + 1);
  if (domain.startsWith("gmail.") && domain !== "gmail.com") {
    return GMAIL_DOMAIN_ERROR;
  }
  return "";
};

export const isValidEmail = (value = "") => !emailValidationError(value);
