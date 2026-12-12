import { useEffect } from "react";
import StatusBadge from "../dashboard/StatusBadge.jsx";
import { awaitingCheckout, dateOnly, money, paymentDeadlineFor } from "./requestUtils.js";

// Booking request details modal, including approve/decline/close actions.
export default function RequestDetailsModal({
  detail,
  today,
  busy,
  readOnly,
  canDecide,
  onClose,
  onDecide,
  onCheckout,
}) {
  useEffect(() => {
    if (!detail) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [detail, onClose]);

  if (!detail) return null;

  return (
    <div
      className="dash-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="request-detail-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <article className="dash-modal-card">
        <header className="dash-modal-head">
          <div>
            <span className="eyebrow">Booking request #{detail.id}</span>
            <h2 id="request-detail-title">{detail.seeker}</h2>
            <p className="muted">
              {detail.accommodation} · {detail.room_type}
            </p>
          </div>
          <button
            type="button"
            className="dash-modal-close"
            onClick={onClose}
            aria-label="Close request details"
          >
            ×
          </button>
        </header>
        <div className="dash-modal-body">
          <div className="req-detail-status">
            <StatusBadge status={detail.status} />
            {["awaiting_payment", "confirmed", "active", "expired"].includes(detail.status) && (
              <StatusBadge status={detail.payment_state} />
            )}
            <small>Requested {dateOnly(detail.created_at)}</small>
          </div>
          <dl className="req-detail-grid">
            <div>
              <dt>Seeker</dt>
              <dd>{detail.seeker}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>
                <a href={`mailto:${detail.email}`}>{detail.email}</a>
              </dd>
            </div>
            <div>
              <dt>Property</dt>
              <dd>{detail.accommodation}</dd>
            </div>
            <div>
              <dt>Room</dt>
              <dd>{detail.room_type}</dd>
            </div>
            <div>
              <dt>Move-in date</dt>
              <dd>{dateOnly(detail.move_in)}</dd>
            </div>
            <div>
              <dt>Rental period</dt>
              <dd>
                {detail.rental_duration} {detail.rental_period} period
                {detail.rental_duration === 1 ? "" : "s"}
              </dd>
            </div>
            <div>
              <dt>Rental ends</dt>
              <dd>{detail.rental_end ? dateOnly(detail.rental_end) : "Calculated on approval"}</dd>
            </div>
            <div>
              <dt>Guests</dt>
              <dd>{detail.guest_count}</dd>
            </div>
            <div><dt>Accommodation type</dt><dd>{detail.accommodation_type}</dd></div>
            <div><dt>Space capacity</dt><dd>{detail.occupied_slots} / {detail.space_capacity} occupants</dd></div>
            <div>
              <dt>Rent per period</dt>
              <dd>{money(detail.rental_unit_price_snapshot)}</dd>
            </div>
            <div>
              <dt>Total rent</dt>
              <dd>{money(detail.rental_total_amount)}</dd>
            </div>
            <div>
              <dt>Payment deadline</dt>
              <dd>{dateOnly(paymentDeadlineFor(detail))} · pay through this date</dd>
            </div>
            <div>
              <dt>Payment status</dt>
              <dd><StatusBadge status={detail.payment_state} /></dd>
            </div>
            {detail.approved_at && (
              <div><dt>Approved</dt><dd>{dateOnly(detail.approved_at)}</dd></div>
            )}
            {detail.confirmed_at && (
              <div><dt>Payment confirmed</dt><dd>{dateOnly(detail.confirmed_at)}</dd></div>
            )}
            {detail.activated_at && (
              <div><dt>Activated</dt><dd>{dateOnly(detail.activated_at)}</dd></div>
            )}
            {detail.expired_at && (
              <div><dt>Expired</dt><dd>{dateOnly(detail.expired_at)}</dd></div>
            )}
            {detail.checked_out_at && (
              <div>
                <dt>Checkout</dt>
                <dd>
                  {dateOnly(detail.checked_out_at)}
                  {detail.checkout_confirmed_by ? ` · ${detail.checkout_confirmed_by}` : ""}
                </dd>
              </div>
            )}
            {detail.extension && (
              <div>
                <dt>Extension</dt>
                <dd>
                  {detail.extension.requested_months} month
                  {detail.extension.requested_months === 1 ? "" : "s"} ·{" "}
                  {detail.extension.status} (ends {dateOnly(detail.extension.requested_end)})
                </dd>
              </div>
            )}
            <div>
              <dt>Request date</dt>
              <dd>{dateOnly(detail.created_at)}</dd>
            </div>
          </dl>
          {detail.note && (
            <div className="req-detail-note">
              <span>Seeker note</span>
              <p>{detail.note}</p>
            </div>
          )}
          {readOnly && (
            <p className="req-readonly-note">
              Read-only oversight. Property owners and staff approve, reject, or close these
              requests.
            </p>
          )}
          <div className="dash-modal-actions">
            <a
              className="btn btn-line btn-sm"
              href={`mailto:${detail.email}?subject=${encodeURIComponent(
                `Your request for ${detail.accommodation}`,
              )}`}
            >
              Contact seeker
            </a>
            {!readOnly && detail.status === "pending" && canDecide && (
              <>
                <button
                  type="button"
                  className="btn btn-sand btn-sm"
                  disabled={busy}
                  onClick={() => onDecide("awaiting_payment")}
                >
                  {busy ? "Saving…" : "Approve request"}
                </button>
                <button
                  type="button"
                  className="btn btn-line btn-sm"
                  disabled={busy}
                  onClick={() => onDecide("declined")}
                >
                  Decline request
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => onDecide("cancelled")}
                >
                  Cancel request
                </button>
              </>
            )}
            {!readOnly &&
              canDecide &&
              ["approved", "awaiting_payment", "confirmed", "active"].includes(detail.status) && (
                <>
                  {awaitingCheckout(detail, today) && (
                    <button
                      type="button"
                      className="btn btn-sand btn-sm"
                      disabled={busy}
                      onClick={() => onCheckout(detail)}
                    >
                      Confirm checkout
                    </button>
                  )}
                  {detail.payment_state === "unpaid" && (
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      disabled={busy}
                      onClick={() => onDecide("cancelled")}
                    >
                      Cancel booking
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => onDecide("terminated")}
                  >
                    Terminate booking
                  </button>
                </>
              )}
          </div>
        </div>
      </article>
    </div>
  );
}
