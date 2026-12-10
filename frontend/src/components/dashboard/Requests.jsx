import "./Requests.css";
import { useEffect, useMemo, useState } from "react";
import StatusBadge from "./StatusBadge.jsx";

const BOOKING_TABS = [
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

const INQUIRY_TABS = [
  ["all", "All inquiries"],
  ["new", "New"],
  ["answered", "Answered"],
];

const money = (value) => `₱${Number(value || 0).toLocaleString()}`;
const dateOnly = (value) => (value ? String(value).slice(0, 10) : "—");
const paymentDeadlineFor = (item) =>
  item.extension && item.extension.status === "approved"
    ? item.extension.previous_rental_end
    : item.payment_deadline;

const matchesTab = (item, key) => {
  if (key === "all") return true;
  if (key === "confirmed") return ["confirmed", "approved"].includes(item.status);
  return item.status === key;
};

function Requests({
  dashboard,
  onChange,
  onReviewExtension,
  onConfirmCheckout,
  busy,
  user,
}) {
  const readOnly = user?.role === "admin";
  const canDecide = user?.role === "owner" || user?.role === "staff";
  const bookings = dashboard.booking_requests || [];
  const extensions = dashboard.extensions || [];
  const inquiries = dashboard.inquiries || [];
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("newest");
  const [inquiryTab, setInquiryTab] = useState("all");
  const [extensionTab, setExtensionTab] = useState("pending");
  const [detail, setDetail] = useState(null);

  useEffect(() => {
    if (!detail) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setDetail(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [detail]);

  const counts = useMemo(
    () =>
      BOOKING_TABS.reduce((accumulator, [key]) => {
        accumulator[key] = bookings.filter((item) => matchesTab(item, key)).length;
        return accumulator;
      }, {}),
    [bookings],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = bookings.filter((item) => {
      if (!matchesTab(item, tab)) return false;
      if (!needle) return true;
      return [item.seeker, item.email, item.accommodation, item.room_type, item.note]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle));
    });
    return rows.sort((a, b) => {
      const left = new Date(a.created_at).getTime();
      const right = new Date(b.created_at).getTime();
      return sort === "oldest" ? left - right : right - left;
    });
  }, [bookings, query, sort, tab]);

  const pendingExtensions = extensions.filter((item) => item.status === "pending");
  const filteredExtensions = useMemo(
    () =>
      extensions
        .filter((item) => extensionTab === "all" || item.status === extensionTab)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [extensions, extensionTab],
  );

  const inquiryCounts = useMemo(
    () => ({
      all: inquiries.length,
      new: inquiries.filter((item) => item.status === "new").length,
      answered: inquiries.filter((item) => item.status === "answered").length,
    }),
    [inquiries],
  );

  const filteredInquiries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return inquiries.filter((item) => {
      if (inquiryTab !== "all" && item.status !== inquiryTab) return false;
      if (!needle) return true;
      return [item.name, item.email, item.accommodation, item.message]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle));
    });
  }, [inquiries, inquiryTab, query]);

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
  const awaitingCheckout = (item) =>
    ["approved", "confirmed", "active"].includes(item.status) &&
    item.payment_state === "paid" &&
    item.rental_end &&
    item.rental_end <= today;

  const decide = async (status) => {
    if (!detail) return;
    const labels = {
      awaiting_payment: "Approve",
      declined: "Decline",
      cancelled: "Cancel",
      completed: "Complete",
      terminated: "Terminate",
    };
    const message =
      status === "awaiting_payment"
        ? `Approve ${detail.seeker}'s request for ${detail.accommodation}? This reserves the selected space, sets the payment deadline to the move-in date, and asks the seeker to pay the full amount.`
        : status === "declined"
          ? `Decline ${detail.seeker}'s request for ${detail.accommodation}? The seeker will be notified and nothing is charged.`
          : status === "cancelled"
            ? `Cancel ${detail.seeker}'s booking request? Paid bookings must use the termination workflow so payment history remains intact.`
            : status === "completed"
              ? `Mark ${detail.seeker}'s stay as completed? This confirms checkout and releases the space for new bookings.`
              : `Terminate ${detail.seeker}'s booking? This releases the space and preserves payment history.`;
    if (!window.confirm(message)) return;
    const ok = await onChange("booking", detail.id, status);
    if (ok) setDetail(null);
    else window.alert(`${labels[status] || "Update"} failed. Check the notice above.`);
  };

  const reviewExtension = async (extension, decision) => {
    const approved = decision === "approved";
    const message = approved
      ? `Approve ${extension.seeker}'s ${extension.requested_months}-month extension at ${extension.accommodation}? The rental end moves to ${dateOnly(extension.requested_end)} and a payment is created, due by ${dateOnly(extension.previous_rental_end)}.`
      : `Decline ${extension.seeker}'s extension request at ${extension.accommodation}? The rental end stays ${dateOnly(extension.previous_rental_end)}.`;
    if (!window.confirm(message)) return;
    const ok = await onReviewExtension(extension.id, decision);
    if (!ok) window.alert("Extension decision failed. Check the notice above.");
  };

  const checkout = async (item) => {
    if (
      !window.confirm(
        `Confirm checkout for ${item.seeker} at ${item.accommodation}? This marks the rental completed and releases the space.`,
      )
    ) {
      return;
    }
    const ok = await onConfirmCheckout(item.id);
    if (ok) setDetail(null);
    else window.alert("Checkout confirmation failed. Check the notice above.");
  };

  return (
    <div className="dashboard-content req">
      <section className="panel req-panel">
        <div className="req-panel-head">
          <div>
            <h2 className="h-sm">Booking requests</h2>
            <p className="muted">
              {readOnly
                ? "Platform oversight of booking and stay requests across all listings. Property owners and staff act on these requests."
                : "Review applications, approve a room, or decline requests that cannot be accommodated."}
            </p>
          </div>
          <div className="req-toolbar">
            <label className="req-search">
              <span>Search</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Seeker, property, room"
              />
            </label>
            <label className="req-sort">
              <span>Sort</span>
              <select value={sort} onChange={(event) => setSort(event.target.value)}>
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
              </select>
            </label>
          </div>
        </div>

        <div className="req-tabs" role="tablist" aria-label="Booking request status">
          {BOOKING_TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              className={tab === key ? "is-active" : ""}
              onClick={() => setTab(key)}
            >
              {label}
              <em>{counts[key]}</em>
            </button>
          ))}
        </div>

        {filtered.length ? (
          <div className="req-list">
            {filtered.map((item) => (
              <article className="req-card" key={item.id}>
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
                    {awaitingCheckout(item) && (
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
                  {item.status === "pending" && !readOnly ? (
                    <button
                      type="button"
                      className="btn req-review-btn btn-sm"
                      disabled={busy}
                      onClick={() => {
                        setDetail(item);
                      }}
                    >
                      Review
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      onClick={() => setDetail(item)}
                    >
                      View details
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="req-empty">
            <p className="empty">
              {bookings.length
                ? "No booking requests match this filter."
                : "No booking requests yet. New applications will appear here."}
            </p>
            {bookings.length > 0 && (
              <button className="btn btn-line btn-sm" onClick={() => { setTab("all"); setQuery(""); }}>
                Show all requests
              </button>
            )}
          </div>
        )}
      </section>

      {extensions.length > 0 && (
        <section className="panel req-panel req-extensions">
          <div className="req-panel-head">
            <div>
              <h2 className="h-sm">Extension requests</h2>
              <p className="muted">
                {readOnly
                  ? "Platform oversight of rental extension requests across all listings."
                  : "Approve or decline rental extensions. Approving moves the rental end and creates a payment due by the current rental end date."}
              </p>
            </div>
            <div className="req-tabs" role="tablist" aria-label="Extension status">
              {[
                ["pending", "Pending"],
                ["all", "All"],
                ["approved", "Approved"],
                ["paid", "Paid"],
                ["declined", "Declined"],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={extensionTab === key}
                  className={extensionTab === key ? "is-active" : ""}
                  onClick={() => setExtensionTab(key)}
                >
                  {label}
                  <em>
                    {key === "all"
                      ? extensions.length
                      : key === "pending"
                        ? pendingExtensions.length
                        : extensions.filter((item) => item.status === key).length}
                  </em>
                </button>
              ))}
            </div>
          </div>
          {filteredExtensions.length ? (
            <div className="req-list">
              {filteredExtensions.map((extension) => (
                <article className="req-card extension-card" key={`x-${extension.id}`}>
                  <div className="req-card-main">
                    <div className="req-card-title">
                      <strong>{extension.seeker}</strong>
                      <StatusBadge status={extension.status} />
                    </div>
                    <p className="req-card-property">
                      {extension.accommodation}
                      {extension.room ? (
                        <>
                          <span aria-hidden="true"> · </span>
                          {extension.room}
                        </>
                      ) : null}
                    </p>
                    <dl className="req-facts">
                      <div>
                        <dt>Requested</dt>
                        <dd>{extension.requested_months} month{extension.requested_months === 1 ? "" : "s"}</dd>
                      </div>
                      <div>
                        <dt>Current end</dt>
                        <dd>{dateOnly(extension.previous_rental_end)}</dd>
                      </div>
                      <div>
                        <dt>New end</dt>
                        <dd>{dateOnly(extension.requested_end)}</dd>
                      </div>
                      <div>
                        <dt>Amount due</dt>
                        <dd>{money(extension.amount_due)}</dd>
                      </div>
                    </dl>
                    {extension.note && <p className="inquiry-message">{extension.note}</p>}
                  </div>
                  <div className="req-card-actions">
                    {extension.status === "pending" && !readOnly && canDecide ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-sand btn-sm"
                          disabled={busy}
                          onClick={() => reviewExtension(extension, "approved")}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="btn btn-line btn-sm"
                          disabled={busy}
                          onClick={() => reviewExtension(extension, "declined")}
                        >
                          Decline
                        </button>
                      </>
                    ) : (
                      <span className="muted">
                        {extension.status === "pending" ? "Awaiting review" : "Reviewed"}
                      </span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="empty">
              {extensions.length
                ? "No extension requests match this filter."
                : "No extension requests yet."}
            </p>
          )}
        </section>
      )}

      <section className="panel req-panel req-inquiries">
        <div className="req-panel-head">
          <div>
            <h2 className="h-sm">General inquiries</h2>
            <p className="muted">
              Questions from visitors and seekers. These are separate from booking requests.
            </p>
          </div>
          <div className="req-tabs" role="tablist" aria-label="Inquiry status">
            {INQUIRY_TABS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={inquiryTab === key}
                className={inquiryTab === key ? "is-active" : ""}
                onClick={() => setInquiryTab(key)}
              >
                {label}
                <em>{inquiryCounts[key]}</em>
              </button>
            ))}
          </div>
        </div>
        {filteredInquiries.length ? (
          <div className="req-list">
            {filteredInquiries.map((item) => (
              <article className="req-card inquiry-card" key={`i-${item.id}`}>
                <div className="req-card-main">
                  <div className="req-card-title">
                    <strong>{item.name}</strong>
                    <StatusBadge status={item.status} />
                  </div>
                  <p className="req-card-property">
                    {item.accommodation}
                    <span aria-hidden="true"> · </span>
                    {item.email}
                  </p>
                  <p className="inquiry-message">{item.message}</p>
                  <small className="muted">Received {dateOnly(item.created_at)}</small>
                </div>
                <div className="req-card-actions">
                  <a
                    className="btn btn-line btn-sm"
                    href={`mailto:${item.email}?subject=${encodeURIComponent(
                      `Reply to your inquiry about ${item.accommodation}`,
                    )}`}
                  >
                    Reply by email
                  </a>
                  {item.status === "new" && !readOnly && (
                    <button
                      type="button"
                      className="btn btn-sand btn-sm"
                      disabled={busy}
                      onClick={() => onChange("inquiry", item.id)}
                    >
                      Mark answered
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="empty">
            {inquiries.length
              ? "No inquiries match this filter."
              : "No inquiries yet. Visitor questions will appear here."}
          </p>
        )}
      </section>

      {detail && (
        <div
          className="dash-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="request-detail-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDetail(null);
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
                onClick={() => setDetail(null)}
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
                      onClick={() => decide("awaiting_payment")}
                    >
                      {busy ? "Saving…" : "Approve request"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      disabled={busy}
                      onClick={() => decide("declined")}
                    >
                      Decline request
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => decide("cancelled")}
                    >
                      Cancel request
                    </button>
                  </>
                )}
                {!readOnly &&
                  canDecide &&
                  ["approved", "awaiting_payment", "confirmed", "active"].includes(detail.status) && (
                    <>
                      {awaitingCheckout(detail) && (
                        <button
                          type="button"
                          className="btn btn-sand btn-sm"
                          disabled={busy}
                          onClick={() => checkout(detail)}
                        >
                          Confirm checkout
                        </button>
                      )}
                      {detail.payment_state === "unpaid" && (
                        <button
                          type="button"
                          className="btn btn-line btn-sm"
                          disabled={busy}
                          onClick={() => decide("cancelled")}
                        >
                          Cancel booking
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy}
                        onClick={() => decide("terminated")}
                      >
                        Terminate booking
                      </button>
                    </>
                  )}
              </div>
            </div>
          </article>
        </div>
      )}
    </div>
  );
}

export default Requests;
