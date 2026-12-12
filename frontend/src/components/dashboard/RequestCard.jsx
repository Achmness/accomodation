import StatusBadge from "../dashboard/StatusBadge.jsx";
import { awaitingCheckout, dateOnly, money, paymentDeadlineFor } from "./requestUtils.js";

// One booking request row. Presentational only; actions are injected by the page.
export default function RequestCard({ item, today, busy, readOnly, onOpen }) {
  const reviewable = item.status === "pending" && !readOnly;
  return (
    <article className="req-card">
      <div className="req-card-main">
        <div className="req-card-title">
          <strong>{item.seeker}</strong>
          <StatusBadge status={item.status} />
          {["awaiting_payment", "confirmed", "active", "expired"].includes(item.status) && (
            <StatusBadge status={item.payment_state} />
          )}
          {item.extension && (
            <StatusBadge
              status="extension"
              label={`Extension ${item.extension.status}`}
            />
          )}
        </div>
        <p className="req-card-property">
          {item.accommodation}
          <span aria-hidden="true"> · </span>
          {item.room_type}
          {awaitingCheckout(item, today) && (
            <span className="req-checkout-flag"> · Awaiting checkout</span>
          )}
        </p>
        <dl className="req-facts">
          <div>
            <dt>Move-in</dt>
            <dd>{dateOnly(item.move_in)}</dd>
          </div>
          <div>
            <dt>Rental ends</dt>
            <dd>{item.rental_end ? dateOnly(item.rental_end) : "Set on approval"}</dd>
          </div>
          <div>
            <dt>Payment deadline</dt>
            <dd>{dateOnly(paymentDeadlineFor(item))}</dd>
          </div>
          <div>
            <dt>Rental</dt>
            <dd>
              {item.rental_duration} {item.rental_period} period
              {item.rental_duration === 1 ? "" : "s"}
            </dd>
          </div>
          <div>
            <dt>Total rent</dt>
            <dd>{money(item.rental_total_amount)}</dd>
          </div>
        </dl>
      </div>
      <div className="req-card-actions">
        {reviewable ? (
          <button
            type="button"
            className="btn req-review-btn btn-sm"
            disabled={busy}
            onClick={() => onOpen(item)}
          >
            Review
          </button>
        ) : (
          <button type="button" className="btn btn-line btn-sm" onClick={() => onOpen(item)}>
            View details
          </button>
        )}
      </div>
    </article>
  );
}
