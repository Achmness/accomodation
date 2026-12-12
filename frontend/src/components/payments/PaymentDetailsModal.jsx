import StatusBadge from "../dashboard/StatusBadge.jsx";
import { dateOnly, methodLabel, money, transactionDate } from "./paymentUtils.js";

// Payment details modal. Cash confirmation is offered only when the server
// marks the row as confirmable and the viewer has write access.
export default function PaymentDetailsModal({
  detail,
  busy,
  readOnly,
  onClose,
  onConfirmCash,
}) {
  if (!detail) return null;

  return (
    <div
      className="dash-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-detail-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <article className="dash-modal-card">
        <header className="dash-modal-head">
          <div>
            <span className="eyebrow">Payment #{detail.id}</span>
            <h2 id="payment-detail-title">{detail.tenant}</h2>
            <p className="muted">
              {detail.property}
              {detail.room ? ` · ${detail.room}` : ""}
            </p>
          </div>
          <button
            type="button"
            className="dash-modal-close"
            onClick={onClose}
            aria-label="Close payment details"
          >
            ×
          </button>
        </header>
        <div className="dash-modal-body">
          <div className="pay-detail-status">
            <StatusBadge status={detail.status} />
            {detail.due_status === "overdue" && detail.status !== "paid" && (
              <StatusBadge status="overdue" />
            )}
            {detail.is_extension && <StatusBadge status="extension" />}
            <small>
              {detail.is_extension
                ? "Extension rent · due at current rental end"
                : "Move-in rent · due by move-in date"}
            </small>
          </div>
          <dl className="req-detail-grid">
            <div>
              <dt>Seeker</dt>
              <dd>{detail.tenant}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>
                <a href={`mailto:${detail.tenant_email}`}>{detail.tenant_email}</a>
              </dd>
            </div>
            <div>
              <dt>Property</dt>
              <dd>{detail.property}</dd>
            </div>
            <div>
              <dt>Room</dt>
              <dd>{detail.room || "Property rental"}</dd>
            </div>
            <div>
              <dt>Booking</dt>
              <dd>#{detail.booking_id}</dd>
            </div>
            <div>
              <dt>Payment</dt>
              <dd>{detail.is_extension ? "Extension rent" : "Full move-in rent"}</dd>
            </div>
            <div>
              <dt>Amount due</dt>
              <dd>{money(detail.amount_due)}</dd>
            </div>
            <div>
              <dt>Amount paid</dt>
              <dd>{money(detail.amount_paid)}</dd>
            </div>
            <div>
              <dt>Remaining balance</dt>
              <dd>{money(detail.balance)}</dd>
            </div>
            <div>
              <dt>Payment method</dt>
              <dd>{methodLabel(detail.method)}</dd>
            </div>
            <div>
              <dt>Reference number</dt>
              <dd className="pay-reference">{detail.reference_number}</dd>
            </div>
            <div>
              <dt>Due date</dt>
              <dd>{dateOnly(detail.due_date)}</dd>
            </div>
            <div>
              <dt>Transaction date</dt>
              <dd>{transactionDate(detail)}</dd>
            </div>
            <div>
              <dt>Receipt number</dt>
              <dd>{detail.receipt_number || "Not issued"}</dd>
            </div>
            {detail.verified_by && (
              <div>
                <dt>Verified by</dt>
                <dd>{detail.verified_by}</dd>
              </div>
            )}
          </dl>
          {detail.needs_reconciliation && (
            <p className="pay-reconcile-note" role="alert">
              The provider confirmed this payment after the booking deadline, so it is flagged
              for reconciliation. The booking was not re-reserved automatically — review the
              stay and contact the seeker before arranging a new booking.
            </p>
          )}
          <p className="pay-detail-note">
            {readOnly
              ? "Monitoring only. Cash settlement recording and payment collection are handled by the property owner or authorized staff."
              : "Confirm cash only after receiving the full balance. Xendit payments and historical Maya payments are marked paid only after their verified provider checks; they cannot be manually confirmed here."}
          </p>
          <div className="dash-modal-actions">
            {detail.receipt_number && detail.status === "paid" && (
              <a
                className="btn btn-line btn-sm"
                href={`/api/payments/${detail.id}/receipt/?download=1`}
              >
                Download receipt
              </a>
            )}
            {!readOnly && detail.can_confirm && (
              <button
                type="button"
                className="btn btn-sand btn-sm"
                disabled={busy}
                onClick={() => onConfirmCash(detail)}
              >
                Confirm cash received
              </button>
            )}
            <button
              type="button"
              className="dash-modal-close"
              onClick={onClose}
              aria-label="Close"
              title="Close"
            >
              ×
            </button>
          </div>
        </div>
      </article>
    </div>
  );
}
