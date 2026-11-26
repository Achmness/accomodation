const LABELS = {
  active: "Active",
  inactive: "Inactive",
  available: "Available",
  occupied: "Occupied",
  maintenance: "Maintenance",
  pending: "Pending",
  approved: "Approved",
  declined: "Rejected",
  cancelled: "Cancelled",
  completed: "Completed",
  terminated: "Terminated",
  paid: "Paid",
  failed: "Failed",
  expired: "Expired",
  refunded: "Refunded",
  overdue: "Overdue",
  new: "New",
  answered: "Answered",
  cash: "Cash",
  paymongo: "PayMongo",
};

function StatusBadge({ status, label }) {
  const value = String(status || "").toLowerCase();
  return (
    <span className={`status-badge status-${value || "neutral"}`}>
      {label || LABELS[value] || status || "—"}
    </span>
  );
}

export default StatusBadge;
