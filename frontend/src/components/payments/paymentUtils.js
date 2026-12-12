// Shared payment helpers used by the owner and staff dashboards.

export const PAYMENT_TABS = [
  ["all", "All transactions"],
  ["paid", "Paid"],
  ["pending", "Processing"],
  ["overdue", "Overdue"],
  ["expired", "Expired"],
  ["failed", "Failed"],
  ["refunded", "Refunded"],
];

export const money = (value) => `₱${Number(value || 0).toLocaleString()}`;

export const dateOnly = (value) => (value ? String(value).slice(0, 10) : "—");

export const manilaDate = (value) => {
  if (!value) return "—";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  const part = (type) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
};

export const transactionDate = (payment) =>
  payment.paid_date || (payment.paid_at ? manilaDate(payment.paid_at) : dateOnly(payment.created_at));

export const methodLabel = (method) =>
  method === "xendit"
    ? "Xendit"
    : method === "maya"
      ? "Maya (legacy)"
      : method === "legacy_online"
        ? "Legacy online"
        : "Cash";
