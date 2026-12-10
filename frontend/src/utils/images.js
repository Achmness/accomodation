// Shared per-image upload limit. Mirrors MAX_IMAGE_SIZE_BYTES in
// backend/core/uploads.py so the browser and API reject the same files.
export const MAX_IMAGE_SIZE_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGE_SIZE_MB = 2;

export const IMAGE_SIZE_ERROR = `Each image must be ${MAX_IMAGE_SIZE_MB} MB or smaller.`;
export const DOCUMENT_SIZE_ERROR = `File size exceeds the ${MAX_IMAGE_SIZE_MB} MB limit. Please choose a smaller file.`;

export const isImageWithinSizeLimit = (file) =>
  Boolean(file) && file.size <= MAX_IMAGE_SIZE_BYTES;

export const formatUploadSize = (file) => {
  if (!file) return "";
  const size = file.size / (1024 * 1024);
  return `${size >= 1 ? size.toFixed(2) : (file.size / 1024).toFixed(0)} ${size >= 1 ? "MB" : "KB"}`;
};

export const oversizedImages = (files = []) =>
  files.filter((file) => !isImageWithinSizeLimit(file));

export const imageSizeErrorMessage = (files = []) => {
  const names = files.map((file) => file?.name).filter(Boolean);
  return names.length
    ? `${IMAGE_SIZE_ERROR} Skipped: ${names.join(", ")}.`
    : IMAGE_SIZE_ERROR;
};
