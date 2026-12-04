const COMPARISON_KEY = "staybnb-comparison-units";

export const COMPARISON_EVENT = "staybnb-comparison-change";
export const COMPARISON_LIMIT = 4;

export function comparisonKey(propertyId, roomId = null) {
  const property = Number(propertyId);
  if (!Number.isFinite(property)) return "";
  if (roomId == null || roomId === "") return `property:${property}`;
  const room = Number(roomId);
  return Number.isFinite(room) ? `room:${room}` : "";
}

function normalizeUnit(value) {
  if (!value || typeof value !== "object") return null;
  const propertyId = Number(value.propertyId);
  if (!Number.isFinite(propertyId)) return null;
  const roomId = value.roomId == null || value.roomId === ""
    ? null
    : Number(value.roomId);
  if (roomId != null && !Number.isFinite(roomId)) return null;
  const key = comparisonKey(propertyId, roomId);
  if (!key) return null;
  return {
    key,
    propertyId,
    roomId,
    propertyName: String(value.propertyName || "").slice(0, 120),
    roomLabel: String(value.roomLabel || "").slice(0, 80),
    propertyType: String(value.propertyType || "").slice(0, 40),
    price: Number.isFinite(Number(value.price)) ? Number(value.price) : null,
  };
}

export function readComparison() {
  try {
    const parsed = JSON.parse(localStorage.getItem(COMPARISON_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const units = [];
    for (const item of parsed) {
      const unit = normalizeUnit(item);
      if (!unit || seen.has(unit.key)) continue;
      seen.add(unit.key);
      units.push(unit);
      if (units.length >= COMPARISON_LIMIT) break;
    }
    return units;
  } catch {
    return [];
  }
}

function notifyComparisonChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(COMPARISON_EVENT));
  }
}

function writeComparison(units) {
  const seen = new Set();
  const normalized = [];
  for (const item of units) {
    const unit = normalizeUnit(item);
    if (!unit || seen.has(unit.key)) continue;
    seen.add(unit.key);
    normalized.push(unit);
    if (normalized.length >= COMPARISON_LIMIT) break;
  }
  try {
    localStorage.setItem(COMPARISON_KEY, JSON.stringify(normalized));
  } catch {
    // Private browsing or storage limits should not break the page.
  }
  notifyComparisonChange();
  return normalized;
}

export function addComparisonUnit(value) {
  const units = readComparison();
  const unit = normalizeUnit(value);
  if (!unit) return { ok: false, reason: "invalid", units };
  if (units.some((item) => item.key === unit.key)) {
    return { ok: false, reason: "duplicate", units };
  }
  if (units.length >= COMPARISON_LIMIT) {
    return { ok: false, reason: "limit", units };
  }
  return { ok: true, units: writeComparison([...units, unit]) };
}

export function removeComparisonUnit(key) {
  return writeComparison(readComparison().filter((item) => item.key !== key));
}

export function removeComparisonUnits(keys) {
  const removed = new Set(keys);
  return writeComparison(readComparison().filter((item) => !removed.has(item.key)));
}

export function clearComparison() {
  return writeComparison([]);
}
