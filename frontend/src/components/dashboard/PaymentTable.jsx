import StatusBadge from "../dashboard/StatusBadge.jsx"; 
import { dateOnly, methodLabel, money, transactionDate } from "./paymentUtils.js";

// The payment transactions table plus pagination controls.
export default function PaymentTable({
  rows,
  filteredCount,
  page,
  totalPages,
  busy,
  readOnly,
  onView,
  onConfirmCash,
  onPageChange,
}) {
  return (
    <>
      <div className="scroll pay-table-wrap">
        <table className="table pay-table">
          <thead>
            <tr>
              <th>Seeker</th>
              <th>Property / room</th>
              <th>Amount due</th>
              <th>Paid</th>
              <th>Balance</th>
              <th>Method</th>
              <th>Reference</th>
              <th>Due date</th>
              <th>Transaction date</th>
              <th>Status</th>
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((payment) => (
              <tr key={payment.id}>
                <td>
                  <strong>{payment.tenant}</strong>
                  <small className="pay-cell-note">{payment.tenant_email}</small>
                </td>
                <td>
                  {payment.property}
                  <small className="pay-cell-note">{payment.room || "Property rental"}</small>
                </td>
                <td>{money(payment.amount_due)}</td>
                <td>{money(payment.amount_paid)}</td>
                <td>{money(payment.balance)}</td>
                <td>{methodLabel(payment.method)}</td>
                <td className="pay-reference">{payment.reference_number}</td>
                <td>{dateOnly(payment.due_date)}</td>
                <td>{transactionDate(payment)}</td>
                <td>
                  <div className="pay-statuses">
                    <StatusBadge status={payment.status} />
                    {payment.due_status === "overdue" && payment.status !== "paid" && (
                      <StatusBadge status="overdue" />
                    )}
                    {payment.is_extension && <StatusBadge status="extension" />}
                    {payment.needs_reconciliation && (
                      <StatusBadge status="pending" label="Reconcile" />
                    )}
                  </div>
                </td>
                <td>
                  <div className="pay-row-actions">
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      onClick={() => onView(payment)}
                    >
                      View
                    </button>
                    {!readOnly && payment.can_confirm && (
                      <button
                        type="button"
                        className="btn btn-sand btn-sm"
                        disabled={busy}
                        onClick={() => onConfirmCash(payment)}
                      >
                        Confirm cash
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pay-pagination">
        <span>
          Showing {rows.length} of {filteredCount} transaction
          {filteredCount === 1 ? "" : "s"}
        </span>
        <div className="actions">
          <button
            type="button"
            className="btn btn-line btn-sm"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            ← Previous
          </button>
          <span className="pay-page-count">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            className="btn btn-line btn-sm"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
          >
            Next →
          </button>
        </div>
      </div>
    </>
  );
}
