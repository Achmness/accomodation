import "./PaymentManagement.css";
import { useEffect, useMemo, useState } from "react";
import StatusBadge from "./StatusBadge.jsx";

const TABS = [
  ["all", "All transactions"],
  ["paid", "Paid"],
  ["pending", "Pending"],
  ["overdue", "Overdue"],
  ["failed", "Failed"],
  ["refunded", "Refunded"],
];

const money = (value) => `₱${Number(value || 0).toLocaleString()}`;
const dateOnly = (value) => (value ? String(value).slice(0, 10) : "—");
const transactionDate = (payment) => dateOnly(payment.paid_at || payment.created_at);

function SummaryCard({ label, value, hint, tone = "neutral" }) {
  return (
    <article className={`pay-summary tone-${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </article>
  );
}

function PaymentManagement({ data, onRefresh, onConfirm, busy }) {
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [propertyId, setPropertyId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState(null);

  useEffect(() => {
    if (!detail) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setDetail(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [detail]);

  useEffect(() => {
    setPage(1);
  }, [tab, query, propertyId, from, to, sort, data]);

  const payments = data?.payments || [];
  const totals = data?.totals;
  const counts = data?.counts || {};

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = payments.filter((payment) => {
      if (tab === "paid" && payment.status !== "paid") return false;
      if (tab === "pending" && payment.status !== "pending") return false;
      if (tab === "failed" && payment.status !== "failed") return false;
      if (tab === "refunded" && payment.status !== "refunded") return false;
      if (tab === "overdue" && (payment.due_status !== "overdue" || payment.status === "paid")) {
        return false;
      }
      if (propertyId && String(payment.property_id) !== String(propertyId)) return false;
      const date = transactionDate(payment);
      if (from && date < from) return false;
      if (to && date > to) return false;
      if (!needle) return true;
      return [payment.tenant, payment.tenant_email, payment.property, payment.room, payment.reference_number]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle));
    });
    return rows.sort((a, b) => {
      const left = new Date(a.created_at).getTime();
      const right = new Date(b.created_at).getTime();
      return sort === "oldest" ? left - right : right - left;
    });
  }, [from, payments, propertyId, query, sort, tab, to]);

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const confirmCash = async (payment) => {
    if (!window.confirm(`Confirm that ${money(payment.amount)} in cash was received from ${payment.tenant}?`)) {
      return;
    }
    const ok = await onConfirm(payment.id);
    if (ok) setDetail(null);
  };

  if (!data) {
    return (
      <div className="dashboard-content pay">
        <section className="panel">
          <p className="empty">Loading payment records…</p>
        </section>
      </div>
    );
  }

  return (
    <div className="dashboard-content pay">
      <div className="pay-summary-grid">
        <SummaryCard
          label="Total collected"
          value={money(totals?.collected)}
          hint={`${counts.paid || 0} paid transaction${counts.paid === 1 ? "" : "s"}`}
          tone="success"
        />
        <SummaryCard
          label="Pending payments"
          value={money(totals?.pending_amount)}
          hint={`${totals?.pending_count || 0} awaiting processing`}
          tone="warning"
        />
        <SummaryCard
          label="Overdue payments"
          value={money(totals?.overdue_amount)}
          hint={`${totals?.overdue || 0} payment${totals?.overdue === 1 ? "" : "s"} past due`}
          tone="danger"
        />
        <SummaryCard
          label="Monthly revenue"
          value={money(totals?.monthly_revenue)}
          hint="Verified payments this month"
          tone="accent"
        />
      </div>

      <section className="panel pay-panel">
        <div className="pay-panel-head">
          <div>
            <h2 className="h-sm">Payment transactions</h2>
            <p className="muted">
              Statuses come from verified cash confirmations and Xendit payment notifications.
            </p>
          </div>
          <div className="pay-actions">
            <button className="btn btn-line btn-sm" onClick={onRefresh} disabled={busy}>
              Refresh records
            </button>
          </div>
        </div>

        <div className="pay-tabs" role="tablist" aria-label="Payment status">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              className={tab === key ? "is-active" : ""}
              onClick={() => setTab(key)}
            >
              {label}
              <em>{counts[key] || 0}</em>
            </button>
          ))}
        </div>

        <div className="pay-filters">
          <label className="pay-search">
            <span>Search</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Seeker, property, reference"
            />
          </label>
          <label>
            <span>Property</span>
            <select value={propertyId} onChange={(event) => setPropertyId(event.target.value)}>
              <option value="">All properties</option>
              {(data.properties || []).map((property) => (
                <option key={property.id} value={property.id}>
                  {property.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>From</span>
            <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label>
            <span>To</span>
            <input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          </label>
          <label>
            <span>Sort</span>
            <select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
        </div>

        {visible.length ? (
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
                  {visible.map((payment) => (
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
                      <td>{payment.method === "xendit" ? "Xendit" : payment.method === "maya" ? "Maya (legacy)" : payment.method === "legacy_online" ? "Legacy online" : "Cash"}</td>
                      <td className="pay-reference">{payment.reference_number}</td>
                      <td>{dateOnly(payment.due_date)}</td>
                      <td>{transactionDate(payment)}</td>
                      <td>
                        <div className="pay-statuses">
                          <StatusBadge status={payment.status} />
                          {payment.due_status === "overdue" && payment.status !== "paid" && (
                            <StatusBadge status="overdue" />
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="pay-row-actions">
                          <button
                            type="button"
                            className="btn btn-line btn-sm"
                            onClick={() => setDetail(payment)}
                          >
                            View
                          </button>
                          {payment.can_confirm && (
                            <button
                              type="button"
                              className="btn btn-sand btn-sm"
                              disabled={busy}
                              onClick={() => confirmCash(payment)}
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
                Showing {visible.length} of {filtered.length} transaction
                {filtered.length === 1 ? "" : "s"}
              </span>
              <div className="actions">
                <button
                  type="button"
                  className="btn btn-line btn-sm"
                  disabled={safePage <= 1}
                  onClick={() => setPage(safePage - 1)}
                >
                  ← Previous
                </button>
                <span className="pay-page-count">
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  className="btn btn-line btn-sm"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(safePage + 1)}
                >
                  Next →
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="pay-empty">
            <p className="empty">
              {payments.length
                ? "No payment transactions match these filters."
                : "No payment transactions yet. Approved bookings will create move-in payments here."}
            </p>
            {payments.length > 0 && (
              <button
                type="button"
                className="btn btn-line btn-sm"
                onClick={() => {
                  setTab("all");
                  setQuery("");
                  setPropertyId("");
                  setFrom("");
                  setTo("");
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </section>

      <section className="panel pay-panel">
        <div className="pay-panel-head">
          <div>
            <h2 className="h-sm">Upcoming move-in payments</h2>
            <p className="muted">Due within the next 30 days.</p>
          </div>
        </div>
        {(data.upcoming || []).length ? (
          <div className="scroll">
            <table className="table pay-table">
              <thead>
                <tr>
                  <th>Seeker</th>
                  <th>Property</th>
                  <th>Amount due</th>
                  <th>Due date</th>
                </tr>
              </thead>
              <tbody>
                {data.upcoming.map((row) => (
                  <tr key={row.id}>
                    <td>{row.booking__seeker__name}</td>
                    <td>{row.booking__accommodation__name}</td>
                    <td>{money(row.amount_due)}</td>
                    <td>{dateOnly(row.due_date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">No move-in payments are due in the next 30 days.</p>
        )}
      </section>

      {detail && (
        <div
          className="dash-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="payment-detail-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDetail(null);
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
                onClick={() => setDetail(null)}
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
                <small>Full rent · before move-in</small>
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
                  <dd>Full rent before move-in</dd>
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
                  <dd>{detail.method === "xendit" ? "Xendit" : detail.method === "maya" ? "Maya (legacy)" : detail.method === "legacy_online" ? "Legacy online" : "Cash"}</dd>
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
                  <dd>{dateOnly(detail.paid_at || detail.created_at)}</dd>
                </div>
                <div>
                  <dt>Receipt number</dt>
                  <dd>{detail.receipt_number || "Not issued"}</dd>
                </div>
              </dl>
              <p className="pay-detail-note">
                Owners can monitor verified transactions and confirm cash receipts. Online
                Xendit payments are confirmed only after verified webhook and payment-status checks.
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
                {detail.can_confirm && (
                  <button
                    type="button"
                    className="btn btn-sand btn-sm"
                    disabled={busy}
                    onClick={() => confirmCash(detail)}
                  >
                    Confirm cash received
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setDetail(null)}
                >
                  Close
                </button>
              </div>
            </div>
          </article>
        </div>
      )}
    </div>
  );
}

export default PaymentManagement;
