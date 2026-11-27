const FAVORITE_PREFIX = "staybnb-favorite-";

export const RECENTLY_VIEWED_KEY = "staybnb-recently-viewed";
export const NOTIFICATIONS_READ_KEY = "staybnb-notifications-read";

export function favoriteKey(id) {
  return `${FAVORITE_PREFIX}${id}`;
}

export function isFavorite(id) {
  try {
    return JSON.parse(localStorage.getItem(favoriteKey(id)) || "false") === true;
  } catch {
    return false;
  }
}

export function setFavorite(id, value) {
  localStorage.setItem(favoriteKey(id), JSON.stringify(Boolean(value)));
}

export function favoriteIds() {
  const ids = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key || !key.startsWith(FAVORITE_PREFIX)) continue;
    try {
      if (JSON.parse(localStorage.getItem(key) || "false") !== true) continue;
    } catch {
      continue;
    }
    const id = Number(key.slice(FAVORITE_PREFIX.length));
    if (Number.isFinite(id)) ids.push(id);
  }
  return ids;
}

export function recordRecentlyViewed(id) {
  const numeric = Number(id);
  if (!Number.isFinite(numeric)) return;
  const next = [numeric, ...recentlyViewedIds().filter((item) => item !== numeric)].slice(0, 12);
  localStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(next));
}

export function recentlyViewedIds() {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENTLY_VIEWED_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.map(Number).filter(Number.isFinite) : [];
  } catch {
    return [];
  }
}

export function clearRecentlyViewed() {
  localStorage.removeItem(RECENTLY_VIEWED_KEY);
}

export function readNotificationIds() {
  try {
    const parsed = JSON.parse(localStorage.getItem(NOTIFICATIONS_READ_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function markNotificationRead(id) {
  const current = readNotificationIds();
  if (current.includes(String(id))) return current;
  const next = [...current, String(id)];
  localStorage.setItem(NOTIFICATIONS_READ_KEY, JSON.stringify(next));
  return next;
}

export function markAllNotificationsRead(ids) {
  const next = [...new Set([...readNotificationIds(), ...ids.map(String)])];
  localStorage.setItem(NOTIFICATIONS_READ_KEY, JSON.stringify(next));
  return next;
}
