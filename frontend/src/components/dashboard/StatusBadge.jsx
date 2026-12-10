const LABELS = {
  active: "Active",
  inactive: "Inactive",
  suspended: "Suspended",
  deactivated: "Deactivated",
  available: "Available",
  occupied: "Occupied",
  maintenance: "Maintenance",
  pending: "Pending",
  awaiting_payment: "Awaiting payment",
  confirmed: "Confirmed",
  approved: "Approved",
  unpublished: "Unpublished",
  rejected: "Rejected",
  declined: "Declined",
  completed: "Completed",
  terminated: "Terminated",
  paid: "Paid",
  unpaid: "Unpaid",
  processing: "Processing",
  failed: "Failed",
  expired: "Expired – unpaid",
  expired_unpaid: "Expired – unpaid",
  cancelled: "Cancelled",
  refunded: "Refunded",
  overdue: "Overdue",
  due: "Due",
  extension: "Extension",
  new: "New",
  answered: "Answered",
  cash: "Cash",
  maya: "Maya (legacy)",
  xendit: "Xendit",
  legacy_online: "Legacy online",
  listed: "Listed",
  removal_requested: "Removal Requested",
  unlisted_removed: "Unlisted / Removed",
  pending_review: "Pending Review",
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
