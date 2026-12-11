// Indicative Minglanilla municipal boundary (WGS84), simplified from the
// NAMRIA/PSA-derived Philippines administrative boundary dataset maintained
// at https://github.com/faeldon/philippines-json-maps (CC BY-IGO source data).
// The same vertices are mirrored in backend/core/views/common.py.
export const MINGLANILLA_CITY = "Minglanilla";
export const MINGLANILLA_CENTER = [10.268, 123.79];
export const MINGLANILLA_POLYGON = [
  [10.237800763, 123.818069535],
  [10.260678879, 123.816267426],
  [10.274198788, 123.811924536],
  [10.292866471, 123.798387285],
  [10.327767463, 123.777928132],
  [10.327592970, 123.775856229],
  [10.326032111, 123.759693123],
  [10.315549463, 123.759454224],
  [10.308110634, 123.748822813],
  [10.297566629, 123.744650807],
  [10.296726710, 123.734471089],
  [10.281530852, 123.751157848],
  [10.262644812, 123.757528013],
  [10.257322901, 123.768908456],
  [10.230152157, 123.780677003],
  [10.237957548, 123.799206015],
];

export const MINGLANILLA_CLAMP_MESSAGE =
  "Pin snapped inside Minglanilla, Cebu — MinglaRent serves Minglanilla only.";

const pointOnSegment = (lat, lng, a, b) => {
  const dx = b[1] - a[1];
  const dy = b[0] - a[0];
  const cross = (lng - a[1]) * dy - (lat - a[0]) * dx;
  if (Math.abs(cross) > 1e-10) return false;
  return (
    lng >= Math.min(a[1], b[1]) - 1e-10 &&
    lng <= Math.max(a[1], b[1]) + 1e-10 &&
    lat >= Math.min(a[0], b[0]) - 1e-10 &&
    lat <= Math.max(a[0], b[0]) + 1e-10
  );
};

export const isInsideMinglanilla = (lat, lng) => {
  const y = Number(lat);
  const x = Number(lng);
  if (!Number.isFinite(y) || !Number.isFinite(x)) return false;
  let inside = false;
  for (let i = 0, j = MINGLANILLA_POLYGON.length - 1; i < MINGLANILLA_POLYGON.length; j = i++) {
    const a = MINGLANILLA_POLYGON[j];
    const b = MINGLANILLA_POLYGON[i];
    if (pointOnSegment(y, x, a, b)) return true;
    if ((a[0] > y) !== (b[0] > y) && x < ((b[1] - a[1]) * (y - a[0])) / (b[0] - a[0]) + a[1]) {
      inside = !inside;
    }
  }
  return inside;
};

export const isOutsideMinglanilla = (lat, lng) => {
  if (lat === "" || lng === "" || lat == null || lng == null) return false;
  const numericLat = Number(lat);
  const numericLng = Number(lng);
  return Number.isFinite(numericLat) && Number.isFinite(numericLng) && !isInsideMinglanilla(numericLat, numericLng);
};

// Project locally to meters, find the nearest municipal edge, then step just
// across that edge toward its interior. This also works for concave boundaries.
export const clampToMinglanilla = (lat, lng) => {
  const targetLat = Number(lat);
  const targetLng = Number(lng);
  if (!Number.isFinite(targetLat) || !Number.isFinite(targetLng)) {
    return { lat: targetLat, lng: targetLng, wasClamped: false };
  }
  if (isInsideMinglanilla(targetLat, targetLng)) {
    return { lat: targetLat, lng: targetLng, wasClamped: false };
  }
  const referenceLat = MINGLANILLA_CENTER[0];
  const metersPerLng = 111320 * Math.cos((referenceLat * Math.PI) / 180);
  const toMeters = (pointLat, pointLng) => [
    (pointLng - MINGLANILLA_CENTER[1]) * metersPerLng,
    (pointLat - referenceLat) * 110540,
  ];
  const point = toMeters(targetLat, targetLng);
  let nearest = null;
  let nearestDistanceSquared = Number.POSITIVE_INFINITY;
  for (let index = 0; index < MINGLANILLA_POLYGON.length; index += 1) {
    const a = toMeters(...MINGLANILLA_POLYGON[index]);
    const b = toMeters(...MINGLANILLA_POLYGON[(index + 1) % MINGLANILLA_POLYGON.length]);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lengthSquared = dx * dx + dy * dy;
    const fraction = lengthSquared
      ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / lengthSquared))
      : 0;
    const candidate = [a[0] + fraction * dx, a[1] + fraction * dy];
    const distanceSquared = (point[0] - candidate[0]) ** 2 + (point[1] - candidate[1]) ** 2;
    if (distanceSquared < nearestDistanceSquared) {
      nearestDistanceSquared = distanceSquared;
      nearest = { point: candidate, dx, dy, length: Math.hypot(dx, dy) };
    }
  }

  if (nearest?.length) {
    const normals = [
      [-nearest.dy / nearest.length, nearest.dx / nearest.length],
      [nearest.dy / nearest.length, -nearest.dx / nearest.length],
    ];
    for (const offset of [0.5, 1, 2, 5, 10]) {
      for (const normal of normals) {
        const snappedX = nearest.point[0] + normal[0] * offset;
        const snappedY = nearest.point[1] + normal[1] * offset;
        const snappedLat = referenceLat + snappedY / 110540;
        const snappedLng = MINGLANILLA_CENTER[1] + snappedX / metersPerLng;
        if (isInsideMinglanilla(snappedLat, snappedLng)) {
          return { lat: snappedLat, lng: snappedLng, wasClamped: true };
        }
      }
    }
  }
  return { lat: MINGLANILLA_CENTER[0], lng: MINGLANILLA_CENTER[1], wasClamped: true };
};
