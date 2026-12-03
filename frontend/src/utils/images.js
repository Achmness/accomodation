// Shared per-image upload limit. Mirrors MAX_IMAGE_SIZE_BYTES in
// backend/core/uploads.py so the browser and API reject the same files.
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_SIZE_MB = 5;

export const IMAGE_SIZE_ERROR = `Each image must be ${MAX_IMAGE_SIZE_MB} MB or smaller.`;

export const isImageWithinSizeLimit = (file) =>
  Boolean(file) && file.size <= MAX_IMAGE_SIZE_BYTES;

export const oversizedImages = (files = []) =>
  files.filter((file) => !isImageWithinSizeLimit(file));

export const imageSizeErrorMessage = (files = []) => {
  const names = files.map((file) => file?.name).filter(Boolean);
  return names.length
    ? `${IMAGE_SIZE_ERROR} Skipped: ${names.join(", ")}.`
    : IMAGE_SIZE_ERROR;
};
