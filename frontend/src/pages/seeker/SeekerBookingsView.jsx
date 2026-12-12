import { Link } from "react-router-dom";
import StatusBadge from "../../components/dashboard/StatusBadge.jsx";
import { formatPrice } from "../../utils/app.js";
import { propertyDetailLink } from "../../utils/propertyNavigation.js";
import {
  BOOKING_FILTERS,
  EmptyState,
  ViewHead,
  formatDay,
  formatDeadline,
  locationOf,
  paymentWindowLabel,
} from "../../components/seeker/SeekerShared.jsx";

export default function SeekerBookingsView({
  bookingRows,
  filteredBookings,
  bookingFilter,
  setBookingFilter,
  bookingCounts,
  bookingToday,
  onPayNow,
  onRequestExtension,
  onReviewBooking,
}) {
  return (
    <section className="seeker-view">
      <ViewHead
        eyebrow="Stays"
        title="Bookings"
        subtitle="Your booking requests, active rentals, and reviews."
      />
      <nav className="seeker-booking-filters" aria-label="Filter bookings by status">
        {BOOKING_FILTERS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`seeker-booking-filter${bookingFilter === key ? " is-active" : ""}`}
            aria-pressed={bookingFilter === key}
            onClick={() => setBookingFilter(key)}
          >
            {label}
            <em>{bookingCounts[key] || 0}</em>
          </button>
        ))}
      </nav>
      {filteredBookings.length ? (
        <div className="seeker-table-wrap">
          <table className="seeker-table">
            <thead>
              <tr>
                <th>Property</th>
                <th>Space</th>
                <th>Monthly rate</th>
                <th>Move-in</th>
                <th>Rental end</th>
                <th>Payment</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {filteredBookings.map((booking) => {
                const paymentRelevant = [
                  "awaiting_payment",
                  "confirmed",
                  "active",
                  "expired",
                  "approved",
                ].includes(booking.status);
                const extension = booking.extension;
                const extensionDue = extension && extension.status === "approved";
                const extensionOverdue =
                  extensionDue && extension.previous_rental_end < bookingToday;
                return (
                  <tr key={booking.id}>
                    <td>
                      <strong>{booking.property}</strong>
                      <small>{locationOf(booking)}</small>
                    </td>
                    <td>{booking.space}</td>
                    <td>{formatPrice(booking.monthly_rate)}</td>
                    <td>{formatDay(booking.move_in)}</td>
                    <td>{formatDay(booking.rental_end)}</td>
                    <td>
                      {extensionDue ? (
                        <>
                          <StatusBadge status={extensionOverdue ? "overdue" : "due"} />
                          <small>
                            Extension deadline {formatDay(extension.previous_rental_end)}
                          </small>
                        </>
                      ) : paymentRelevant ? (
                        <>
                          <StatusBadge
                            status={
                              booking.status === "expired"
                                ? "expired_unpaid"
                                : booking.payment_state
                            }
                          />
                          <small>
                            {booking.status === "expired"
                                ? `Deadline passed ${formatDeadline(booking.payment_deadline)}`
                              : booking.payment_state === "paid"
                                ? "Fully paid"
                                  : (
                                    <>
                                      Deadline {formatDeadline(booking.payment_deadline)}
                                      <span className="payment-window-remaining">
                                        {paymentWindowLabel(booking.payment_deadline)}
                                      </span>
                                    </>
                                  )}
                          </small>
                        </>
                      ) : (
                        <small>Not required yet</small>
                      )}
                    </td>
                    <td>
                      <StatusBadge status={booking.status} />
                      {booking.awaiting_checkout && (
                        <small>Awaiting checkout</small>
                      )}
                      {extension && extension.status === "pending" && (
                        <small>Extension pending</small>
                      )}
                      {extension && extension.status === "approved" && (
                        <small>
                          {extensionOverdue ? "Extension overdue" : "Extension payment due"}
                        </small>
                      )}
                      {extension && extension.status === "paid" && (
                        <small>Extension paid</small>
                      )}
                      {extension && extension.status === "declined" && (
                        <small>Extension declined</small>
                      )}
                    </td>
                    <td>
                      <div className="seeker-row-actions">
                        <Link
                          className="btn btn-line btn-sm"
                          to={propertyDetailLink(booking.property_id, "bookings")}
                        >
                          View property
                        </Link>
                        {booking.can_pay && (
                          <button
                            type="button"
                            className="btn btn-dark btn-sm"
                            onClick={onPayNow}
                          >
                            Pay now
                          </button>
                        )}
                        {booking.can_request_extension && (
                          <button
                            type="button"
                            className="btn btn-line btn-sm"
                            onClick={() => onRequestExtension(booking)}
                          >
                            Request extension
                          </button>
                        )}
                        {booking.review ? (
                          <span className="seeker-review-badge">
                            <span className="seeker-review-stars" aria-hidden="true">
                              {"★".repeat(Math.round(booking.review.overall_rating || 0))}
                              {"☆".repeat(5 - Math.round(booking.review.overall_rating || 0))}
                            </span>
                            <strong>{Number(booking.review.overall_rating || 0).toFixed(1)}</strong>
                            <button
                              type="button"
                              className="seeker-review-edit"
                              onClick={() => onReviewBooking(booking)}
                            >
                              Edit
                            </button>
                          </span>
                        ) : booking.can_review ? (
                          <button
                            type="button"
                            className="btn btn-accent btn-sm seeker-rate-btn"
                            onClick={() => onReviewBooking(booking)}
                          >
                            ★ Rate stay
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          title={bookingRows.length ? "No bookings match this filter" : "No bookings yet"}
          body={
            bookingRows.length
              ? "Choose another status to see your other bookings."
              : "When you request a booking, its status will appear here."
          }
        />
      )}
    </section>
  );
}
