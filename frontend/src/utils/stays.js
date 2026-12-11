const FAVORITE_PREFIX = "staybnb-favorite-";

export const NOTIFICATIONS_READ_KEY = "staybnb-notifications-read";

function scopeKey(scope) {
  return String(scope || "guest").replace(/[^a-zA-Z0-9_-]/g, "_");
}

export function favoriteKey(id, scope = "guest") {
  return `${FAVORITE_PREFIX}${scopeKey(scope)}-${id}`;
}

export function isFavorite(id, scope = "guest") {
  try {
    return JSON.parse(localStorage.getItem(favoriteKey(id, scope)) || "false") === true;
  } catch {
    return false;
  }
}

export function setFavorite(id, value, scope = "guest") {
  localStorage.setItem(favoriteKey(id, scope), JSON.stringify(Boolean(value)));
}

export function favoriteIds(scope = "guest") {
  const ids = [];
  const prefix = `${FAVORITE_PREFIX}${scopeKey(scope)}-`;
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key || !key.startsWith(prefix)) continue;
    try {
      if (JSON.parse(localStorage.getItem(key) || "false") !== true) continue;
    } catch {
      continue;
    }
    const id = Number(key.slice(prefix.length));
    if (Number.isFinite(id)) ids.push(id);
  }
  return ids;
}

export function clearFavoriteScope(scope = "guest") {
  const prefix = `${FAVORITE_PREFIX}${scopeKey(scope)}-`;
  for (let index = localStorage.length - 1; index >= 0; index -= 1) {
    const key = localStorage.key(index);
    if (key?.startsWith(prefix)) localStorage.removeItem(key);
  }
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
