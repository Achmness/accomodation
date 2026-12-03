"""Shared image-upload limits and validation helpers.

Keep these values in sync with frontend/src/utils/images.js so the browser and
the API reject the same files.
"""

MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024
MAX_IMAGE_SIZE_MB = 5
MAX_IMAGE_SIZE_ERROR = f"Each image must be {MAX_IMAGE_SIZE_MB} MB or smaller."
ALLOWED_IMAGE_SUFFIXES = (".jpg", ".jpeg", ".png", ".webp")


def image_size_error(upload):
    """Return a clear per-file error when an upload exceeds the limit."""
    if upload is not None and upload.size > MAX_IMAGE_SIZE_BYTES:
        return f'{MAX_IMAGE_SIZE_ERROR} "{upload.name}" is too large.'
    return ""
