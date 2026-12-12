import "./Requests.css";
import { useMemo, useState } from "react";
import ExtensionRequestCard from "../requests/ExtensionRequestCard.jsx";
import InquiryCard from "../requests/InquiryCard.jsx";
import RequestCard from "../requests/RequestCard.jsx";
import RequestDetailsModal from "../requests/RequestDetailsModal.jsx";
import RequestStatusTabs from "../requests/RequestStatusTabs.jsx";
import {
  BOOKING_TABS,
  EXTENSION_TABS,
  INQUIRY_TABS,
  dateOnly,
  extensionTabCount,
  manilaToday,
  matchesTab,
} from "../requests/requestUtils.js";

// Shared booking-request workspace used by both owner and staff dashboards.
// Which records arrive here is decided server-side by the authenticated user.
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

  const today = manilaToday();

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

        <RequestStatusTabs
          tabs={BOOKING_TABS}
          active={tab}
          counts={counts}
          ariaLabel="Booking request status"
          onChange={setTab}
        />

        {filtered.length ? (
          <div className="req-list">
            {filtered.map((item) => (
              <RequestCard
                key={item.id}
                item={item}
                today={today}
                busy={busy}
                readOnly={readOnly}
                onOpen={setDetail}
              />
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
              <button
                className="btn btn-line btn-sm"
                onClick={() => {
                  setTab("all");
                  setQuery("");
                }}
              >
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
            <RequestStatusTabs
              tabs={EXTENSION_TABS}
              active={extensionTab}
              counts={Object.fromEntries(
                EXTENSION_TABS.map(([key]) => [key, extensionTabCount(extensions, key)]),
              )}
              ariaLabel="Extension status"
              onChange={setExtensionTab}
            />
          </div>
          {filteredExtensions.length ? (
            <div className="req-list">
              {filteredExtensions.map((extension) => (
                <ExtensionRequestCard
                  key={`x-${extension.id}`}
                  extension={extension}
                  busy={busy}
                  readOnly={readOnly}
                  canDecide={canDecide}
                  onReview={reviewExtension}
                />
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
          <RequestStatusTabs
            tabs={INQUIRY_TABS}
            active={inquiryTab}
            counts={inquiryCounts}
            ariaLabel="Inquiry status"
            onChange={setInquiryTab}
          />
        </div>
        {filteredInquiries.length ? (
          <div className="req-list">
            {filteredInquiries.map((item) => (
              <InquiryCard
                key={`i-${item.id}`}
                item={item}
                busy={busy}
                readOnly={readOnly}
                onMarkAnswered={() => onChange("inquiry", item.id)}
              />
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

      <RequestDetailsModal
        detail={detail}
        today={today}
        busy={busy}
        readOnly={readOnly}
        canDecide={canDecide}
        onClose={() => setDetail(null)}
        onDecide={decide}
        onCheckout={checkout}
      />
    </div>
  );
}

export default Requests;
