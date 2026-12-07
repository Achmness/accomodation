const LABELS = {
  active: "Active",
  inactive: "Inactive",
  suspended: "Suspended",
  deactivated: "Deactivated",
  available: "Available",
  occupied: "Occupied",
  maintenance: "Maintenance",
  pending: "Pending",
  approved: "Approved",
  unpublished: "Unpublished",
  rejected: "Rejected",
  declined: "Rejected",
  completed: "Completed",
  terminated: "Terminated",
  paid: "Paid",
  failed: "Failed",
  expired: "Expired",
  cancelled: "Cancelled",
  refunded: "Refunded",
  overdue: "Overdue",
  new: "New",
  answered: "Answered",
  cash: "Cash",
  maya: "Maya (legacy)",
  xendit: "Xendit",
  legacy_online: "Legacy online",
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
