// Shared request helpers used by the owner and staff dashboards.

export const BOOKING_TABS = [
  ["all", "All requests"],
  ["pending", "Pending"],
  ["awaiting_payment", "Awaiting payment"],
  ["confirmed", "Confirmed"],
  ["active", "Active"],
  ["expired", "Expired"],
  ["declined", "Declined"],
  ["completed", "Completed"],
  ["cancelled", "Cancelled"],
  ["terminated", "Terminated"],
];

export const INQUIRY_TABS = [
  ["all", "All inquiries"],
  ["new", "New"],
  ["answered", "Answered"],
];

export const EXTENSION_TABS = [
  ["pending", "Pending"],
  ["all", "All"],
  ["approved", "Approved"],
  ["paid", "Paid"],
  ["declined", "Declined"],
];

export const money = (value) => `₱${Number(value || 0).toLocaleString()}`;

export const dateOnly = (value) => (value ? String(value).slice(0, 10) : "—");

export const paymentDeadlineFor = (item) =>
  item.extension && item.extension.status === "approved"
    ? item.extension.previous_rental_end
    : item.payment_deadline;

export const matchesTab = (item, key) => {
  if (key === "all") return true;
  if (key === "confirmed") return ["confirmed", "approved"].includes(item.status);
  return item.status === key;
};

export const awaitingCheckout = (item, today) =>
  ["approved", "confirmed", "active"].includes(item.status) &&
  item.payment_state === "paid" &&
  Boolean(item.rental_end) &&
  item.rental_end <= today;

export const manilaToday = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });

export const extensionTabCount = (extensions, key) => {
  if (key === "all") return extensions.length;
  return extensions.filter((item) => item.status === key).length;
};
