import "./Requests.css";
import { useEffect, useMemo, useState } from "react";
import StatusBadge from "./StatusBadge.jsx";

const BOOKING_TABS = [
  ["all", "All requests"],
  ["pending", "Pending"],
  ["approved", "Approved"],
  ["declined", "Rejected"],
  ["cancelled", "Cancelled"],
  ["completed", "Completed"],
  ["terminated", "Terminated"],
];

const INQUIRY_TABS = [
  ["all", "All inquiries"],
  ["new", "New"],
  ["answered", "Answered"],
];

const money = (value) => `₱${Number(value || 0).toLocaleString()}`;
const dateOnly = (value) => (value ? String(value).slice(0, 10) : "—");

function Requests({ dashboard, onChange, busy, user }) {
  const readOnly = user?.role === "admin";
  const userCanDecide = user?.role === "owner" || user?.role === "admin";
  const bookings = dashboard.booking_requests || [];
  const inquiries = dashboard.inquiries || [];
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("newest");
  const [inquiryTab, setInquiryTab] = useState("all");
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
    () => ({
      all: bookings.length,
      pending: bookings.filter((item) => item.status === "pending").length,
      approved: bookings.filter((item) => item.status === "approved").length,
      declined: bookings.filter((item) => item.status === "declined").length,
      cancelled: bookings.filter((item) => item.status === "cancelled").length,
      completed: bookings.filter((item) => item.status === "completed").length,
      terminated: bookings.filter((item) => item.status === "terminated").length,
    }),
    [bookings],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = bookings.filter((item) => {
      if (tab !== "all" && item.status !== tab) return false;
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

  const decide = async (status) => {
    if (!detail) return;
    const labels = { approved: "Approve", declined: "Reject", cancelled: "Cancel", completed: "Complete", terminated: "Terminate" };
    const message =
      status === "approved"
        ? `Approve ${detail.seeker}'s request for ${detail.accommodation}? This reserves the selected space and checks its current capacity.`
        : status === "declined"
          ? `Reject ${detail.seeker}'s request for ${detail.accommodation}?`
          : status === "cancelled"
            ? `Cancel ${detail.seeker}'s booking request? Paid bookings must use the termination workflow so payment history remains intact.`
            : status === "completed"
              ? `Mark ${detail.seeker}'s stay as completed? This releases the space for new bookings.`
              : `Terminate ${detail.seeker}'s booking? This releases the space and preserves payment history.`;
    if (!window.confirm(message)) return;
    const ok = await onChange("booking", detail.id, status);
    if (ok) setDetail(null);
    else window.alert(labels[status] + " failed. Check the notice above.");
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
                : "Review applications, approve a room, or reject requests that cannot be accommodated."}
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
                  </div>
                  <p className="req-card-property">
                    {item.accommodation}
                    <span aria-hidden="true"> · </span>
                    {item.room_type}
                  </p>
                  <dl className="req-facts">
                    <div>
                      <dt>Move-in</dt>
                      <dd>{dateOnly(item.move_in)}</dd>
                    </div>
                    <div>
                      <dt>Requested</dt>
                      <dd>{dateOnly(item.created_at)}</dd>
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
                  <dt>Payment due</dt>
                  <dd>{dateOnly(detail.payment_due_date)} · before move-in</dd>
                </div>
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
                {!readOnly && detail.status === "pending" && (
                  <>
                    <button
                      type="button"
                      className="btn btn-sand btn-sm"
                      disabled={busy}
                      onClick={() => decide("approved")}
                    >
                      {busy ? "Saving…" : "Approve request"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      disabled={busy}
                      onClick={() => decide("declined")}
                    >
                      Reject request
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
                {!readOnly && detail.status === "approved" && userCanDecide && <>
                  <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => decide("cancelled")}>Cancel booking</button>
                  <button type="button" className="btn btn-sand btn-sm" disabled={busy} onClick={() => decide("completed")}>Mark completed</button>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => decide("terminated")}>Terminate booking</button>
                </>}
              </div>
            </div>
          </article>
        </div>
      )}
    </div>
  );
}

export default Requests;
