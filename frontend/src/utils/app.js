export const TYPES = ["Boarding house", "Apartment", "House", "Dormitory"];

export const formatPrice = (value) => `₱${Number(value || 0).toLocaleString()}`;

export const staffRole = (user) =>
  user && ["admin", "owner", "staff"].includes(user.role);

export const firstName = (name = "") =>
  String(name).trim().split(/\s+/)[0] || "there";

export const initials = (name = "") =>
  String(name)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "?";
