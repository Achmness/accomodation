export const TYPES = ["Boarding house", "Apartment", "House", "Dormitory"];

export const formatPrice = (value) => `₱${Number(value || 0).toLocaleString()}`;

export const staffRole = (user) =>
  user && ["admin", "owner", "staff"].includes(user.role);
