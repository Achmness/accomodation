import "./PaymentDashboardPage.css";
import { useCallback, useEffect, useState } from "react";
import { api } from "../services/api.js";
import StatusBadge from "../components/dashboard/StatusBadge.jsx";

const money = (value) => `₱${Number(value || 0).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;
const statusLabel = (value) => value === "cancelled_unpaid"
  ? "Canceled (Unpaid past move-in)"
  : String(value || "unpaid").replaceAll("_", " ");
const byDueDate = (left, right) => String(left.due_date || "").localeCompare(String(right.due_date || ""));

function formatDate(value) {
  if (!value) return "—";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00+08:00`)
    : new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function methodLabel(method) {
  if (method === "xendit") return "Xendit";
  if (method === "maya") return "Maya (legacy)";
  if (method === "legacy_online") return "Legacy online";
  return "Cash";
}

function shortReference(value) {
  const text = String(value || "");
  if (!text) return "";
  return text.length > 16 ? `${text.slice(0, 8)}…${text.slice(-4)}` : text;
}

export default function PaymentDashboardPage({ user, embedded = false }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(0);
  const [detailBooking, setDetailBooking] = useState(null);
  const [historyLimit, setHistoryLimit] = useState(5);
  const [receiptState, setReceiptState] = useState(null);
  const [filter, setFilter] = useState("all");
  const [historyQuery, setHistoryQuery] = useState("");
  const [methodBooking, setMethodBooking] = useState(null);
  const [messageBooking, setMessageBooking] = useState(null);
  const [messageText, setMessageText] = useState("");
  const [messageError, setMessageError] = useState("");
  const [messageBusy, setMessageBusy] = useState(false);
  const [cancelTarget, setCancelTarget] = useState(null);
  const hasPendingCash = Boolean(
    data?.payments?.some((payment) => payment.method === "cash" && payment.status === "pending"),
  );

  useEffect(() => {
    if (!receiptState && !detailBooking && !methodBooking && !messageBooking && !cancelTarget) {
      return undefined;
    }
    const closeOnEscape = (event) => {
      if (event.key !== "Escape") return;
      setReceiptState(null);
      setDetailBooking(null);
      setMethodBooking(null);
      setMessageBooking(null);
      setCancelTarget(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [
    Boolean(receiptState),
    Boolean(detailBooking),
    Boolean(methodBooking),
    Boolean(messageBooking),
    Boolean(cancelTarget),
  ]);

  useEffect(() => {
    if (filter === "all") return;
    const targetId =
      filter === "attention"
        ? "payment-section-attention"
        : filter === "upcoming"
          ? "payment-section-upcoming"
          : "payment-section-history";
    const target = document.getElementById(targetId);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [filter]);

  const load = useCallback(() => {
    const returnedFromOnlinePayment = new URLSearchParams(window.location.search).get("payment") === "return";
    return api(`/api/payments/${returnedFromOnlinePayment ? "?refresh_online=1" : ""}`)
      .then((payload) => {
        setData({
          bookings: Array.isArray(payload?.bookings) ? payload.bookings : [],
          payments: Array.isArray(payload?.payments) ? payload.payments : [],
          xenditVerificationPending: Boolean(payload?.xendit_verification_pending),
        });
        setError("");
      })
      .catch((loadError) => setError(loadError.message));
  }, []);

  useEffect(() => {
    if (user?.role !== "seeker") return undefined;
    load();
    const refresh = () => {
      if (document.visibilityState === "visible") load();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load, user?.id]);

  useEffect(() => {
    if (user?.role !== "seeker" || !hasPendingCash) return undefined;
    const refreshPendingCash = () => {
      if (document.visibilityState === "visible") load();
    };
    const intervalId = window.setInterval(refreshPendingCash, 10000);
    return () => window.clearInterval(intervalId);
  }, [hasPendingCash, load, user?.id]);

  if (user?.role !== "seeker") {
    return (
      <main className="container content-page">
        <h1>Rental payments</h1>
        <p>Sign in with a seeker account to see your move-in payments.</p>
      </main>
    );
  }

  if (!data) {
    const loadingMessage = error || "Loading payments…";
    return embedded ? (
      <div className="page-loading">{loadingMessage}</div>
    ) : (
      <main className="page-loading">{loadingMessage}</main>
    );
  }

  const pay = async (booking, method, alreadySettledInCash = false) => {
    setBusy(booking.id);
    setError("");
    setNotice("");
    try {
      const result = await api(`/api/payments/bookings/${booking.id}/${method}/`, {
        method: "POST",
        body: {},
      });
      if (method === "xendit") {
        if (!result.checkout_url) {
          setError(
            result.message ||
              "A pending online payment exists without a checkout link. Cancel it and try again.",
          );
          await load();
          return;
        }
        location.assign(result.checkout_url);
      } else {
        await load();
        setNotice(
          alreadySettledInCash
            ? "Cash payment reported. It will be marked paid after the property owner or authorized staff confirms receipt."
            : "Cash payment is pending. Pay the property owner or authorized staff in person.",
        );
      }
    } catch (paymentError) {
      setError(paymentError.message);
    } finally {
      setBusy(0);
    }
  };

  const cancelCheckout = async (payment) => {
    setBusy(payment.booking_id);
    setError("");
    setNotice("");
    try {
      await api(`/api/payments/${payment.id}/cancel/`, { method: "POST", body: {} });
      await load();
      setNotice("Online checkout canceled. You can choose a payment method again.");
    } catch (cancelError) {
      setError(cancelError.message);
    } finally {
      setBusy(0);
    }
  };

  const openMessageOwner = (booking) => {
    setMessageError("");
    setMessageText(
      `Hi, I'd like help with the move-in payment for ${booking.property || "my booking"}` +
        `${booking.room ? ` (${booking.room})` : ""} — booking #${booking.id}.`,
    );
    setMessageBooking(booking);
  };

  const sendOwnerMessage = async (event) => {
    event.preventDefault();
    if (!messageBooking) return;
    if (!messageBooking.property_id) {
      setMessageError("This booking is missing its property link. Please try again later.");
      return;
    }
    const text = messageText.trim();
    if (text.length < 5) {
      setMessageError("Please write a short message before sending.");
      return;
    }
    setMessageBusy(true);
    setMessageError("");
    try {
      await api(`/api/properties/${messageBooking.property_id}/inquiries/`, {
        method: "POST",
        body: {
          name: user?.name || "Seeker",
          email: user?.email || "",
          message: text,
        },
      });
      setMessageBooking(null);
      setMessageText("");
      setNotice("Message sent to the property team.");
    } catch (messageSendError) {
      setMessageError(messageSendError.message);
    } finally {
      setMessageBusy(false);
    }
  };

  const confirmCancelCheckout = async () => {
    const target = cancelTarget;
    setCancelTarget(null);
    if (target) await cancelCheckout(target);
  };

  const viewReceipt = async (payment) => {
    setReceiptState({ payment, details: null, error: "" });
    try {
      const details = await api(`/api/payments/${payment.id}/receipt/`);
      setReceiptState({ payment, details, error: "" });
    } catch (receiptError) {
      setReceiptState({ payment, details: null, error: receiptError.message });
    }
  };

  const uniqueBookings = Array.from(new Map(data.bookings.map((booking) => [booking.id, booking])).values());
  const uniquePayments = Array.from(new Map(data.payments.map((payment) => [payment.id, payment])).values());
  const paymentsByBooking = new Map();
  uniquePayments.forEach((payment) => {
    const rows = paymentsByBooking.get(payment.booking_id) || [];
    rows.push(payment);
    paymentsByBooking.set(payment.booking_id, rows);
  });

  const cancelledUnpaidBookings = uniqueBookings.filter((booking) => booking.auto_cancelled_unpaid);
  const obligations = uniqueBookings.filter((booking) => booking.payment_status !== "paid" && !booking.auto_cancelled_unpaid);
  const overdueBookings = obligations
    .filter((booking) => booking.payment_status === "overdue")
    .sort(byDueDate);
  const upcomingBookings = obligations
    .filter((booking) => booking.payment_status !== "overdue")
    .sort(byDueDate);
  const totalDue = obligations.reduce((total, booking) => total + Number(booking.amount_due || 0), 0);
  const totalOverdue = overdueBookings.reduce((total, booking) => total + Number(booking.amount_due || 0), 0);
  const paidPayments = uniquePayments.filter((payment) => payment.status === "paid");
  const totalPaid = paidPayments.reduce((total, payment) => total + Number(payment.amount || 0), 0);
  const paymentHistory = uniquePayments
    .filter((payment) => payment.status === "paid")
    .sort((left, right) => String(right.paid_at || right.created_at || "").localeCompare(String(left.paid_at || left.created_at || "")));

  const historyQueryText = historyQuery.trim().toLowerCase();
  const filteredHistory = paymentHistory.filter((payment) => {
    if (!historyQueryText) return true;
    return `${payment.property || ""} ${payment.room || ""}`
      .toLowerCase()
      .includes(historyQueryText);
  });

  const filterCounts = {
    attention: overdueBookings.length,
    upcoming: upcomingBookings.length,
    history: paymentHistory.length,
  };

  const unavailableMessage = (booking) => {
    if (booking.payment_status === "overdue") {
      return "Payment overdue. Please settle this payment with the property owner.";
    }
    if (booking.status !== "approved") {
      return "Payment opens once the property owner approves this booking.";
    }
    return "This payment is not available right now.";
  };

  const renderObligation = (booking, kind) => {
    const bookingPayments = paymentsByBooking.get(booking.id) || [];
    const pendingPayment = bookingPayments.find((payment) => payment.status === "pending");
    const isAutoCancelled = Boolean(booking.auto_cancelled_unpaid);
    const isOverdue = booking.payment_status === "overdue" && booking.status === "approved";
    const canCancelPending = !isAutoCancelled && pendingPayment && ["xendit", "maya"].includes(pendingPayment.method);
    const canResumePending = pendingPayment?.method === "xendit";
    const isCashPending = pendingPayment?.method === "cash";
    const isOnlinePending = pendingPayment && !isCashPending;
    const payableNow = booking.can_pay && !pendingPayment;
    const statusClass = String(booking.payment_status || "unpaid").replaceAll("_", "-");

    let actionNote = "";
    if (isOverdue) {
      actionNote = booking.can_pay
        ? `Payment is due. Online checkout remains open through move-in; coordinate with the property owner for offline settlement by ${formatDate(booking.auto_cancel_deadline)}.`
        : `Online checkout is locked. Coordinate directly with the property owner. Offline settlement is due by ${formatDate(booking.auto_cancel_deadline)}.`;
    } else if (booking.auto_cancelled_unpaid) {
      actionNote = "This booking was canceled because full rent was not paid within one day after move-in.";
    } else if (isOnlinePending) {
      if (pendingPayment.method === "xendit") {
        actionNote = "Checkout started but not completed. Resume it, or cancel to choose another method.";
      } else if (pendingPayment.method === "maya") {
        actionNote = "Legacy Maya checkout pending. Cancel it to pay again with Xendit.";
      } else {
        actionNote = "Legacy online payment pending verification.";
      }
    } else if (isCashPending) {
      actionNote = "Cash awaiting owner/staff confirmation.";
    } else if (!booking.can_pay) {
      actionNote = unavailableMessage(booking);
    } else {
      actionNote = `Online checkout is available until ${formatDate(booking.move_in)}.`;
    }

    return (
      <article className={`payment-obligation payment-obligation--${kind}`} key={booking.id}>
        <div className="payment-obligation-row">
          <div className="payment-obligation-main">
            <div className="payment-obligation-title-line">
              <h3>{booking.property || `Accommodation booking #${booking.id}`}</h3>
              <span className={`payment-status status-${statusClass}`}>
                {statusLabel(booking.payment_status)}
              </span>
            </div>
            <p className="payment-obligation-subtitle">
              {booking.room || "Property rental"} <span aria-hidden="true">·</span> Move-in {formatDate(booking.move_in)}
            </p>
            <div className="payment-obligation-meta">
              <span>Due {formatDate(booking.due_date)}</span>
              <span>Full rent</span>
              {booking.status === "approved" && booking.payment_status !== "paid" && (
                <span>Auto-cancel deadline {formatDate(booking.auto_cancel_deadline)}</span>
              )}
            </div>
          </div>
          <strong className="payment-obligation-amount">{money(booking.amount_due)}</strong>
          <div className="payment-obligation-actions">
            <div className="payment-obligation-button-group">
              {!isAutoCancelled && isOverdue && (
                <>
                  {canResumePending && booking.can_pay && (
                    <button
                      type="button"
                      className="btn btn-dark btn-sm"
                      disabled={busy === booking.id}
                      onClick={() => pay(booking, "xendit")}
                    >
                      Resume payment
                    </button>
                  )}
                  {payableNow && (
                    <button
                      type="button"
                      className="btn btn-dark btn-sm"
                      disabled={busy === booking.id}
                      onClick={() => setMethodBooking(booking)}
                    >
                      Pay now
                    </button>
                  )}
                  {!pendingPayment && (
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      disabled={busy === booking.id}
                      onClick={() => pay(booking, "cash", true)}
                    >
                      I paid in cash
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-dark btn-sm"
                    onClick={() => openMessageOwner(booking)}
                  >
                    Message owner
                  </button>
                  <button
                    type="button"
                    className="btn btn-line btn-sm"
                    aria-haspopup="dialog"
                    onClick={() => setDetailBooking(booking)}
                  >
                    View details
                  </button>
                </>
              )}

              {!isAutoCancelled && !isOverdue && isOnlinePending && (
                <>
                  {canResumePending && (
                    <button
                      type="button"
                      className="btn btn-dark btn-sm"
                      disabled={busy === booking.id}
                      onClick={() => pay(booking, "xendit")}
                    >
                      Resume payment
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-line btn-sm"
                    aria-haspopup="dialog"
                    onClick={() => setDetailBooking(booking)}
                  >
                    View details
                  </button>
                  {!canResumePending && pendingPayment.method === "legacy_online" && (
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      onClick={() => openMessageOwner(booking)}
                    >
                      Message owner
                    </button>
                  )}
                </>
              )}

              {!isAutoCancelled && !isOverdue && isCashPending && (
                <>
                  <button
                    type="button"
                    className="btn btn-dark btn-sm"
                    aria-haspopup="dialog"
                    onClick={() => setDetailBooking(booking)}
                  >
                    View details
                  </button>
                  <button
                    type="button"
                    className="btn btn-line btn-sm"
                    onClick={() => openMessageOwner(booking)}
                  >
                    Message owner
                  </button>
                </>
              )}

              {!isAutoCancelled && !isOverdue && payableNow && (
                <>
                  <button
                    type="button"
                    className="btn btn-dark btn-sm"
                    disabled={busy === booking.id}
                    onClick={() => setMethodBooking(booking)}
                  >
                    Pay now
                  </button>
                  <button
                    type="button"
                    className="btn btn-line btn-sm"
                    aria-haspopup="dialog"
                    onClick={() => setDetailBooking(booking)}
                  >
                    View details
                  </button>
                </>
              )}

              {(isAutoCancelled || (!isOverdue && !pendingPayment && !payableNow)) && (
                <button
                  type="button"
                  className="btn btn-line btn-sm"
                  aria-haspopup="dialog"
                  onClick={() => setDetailBooking(booking)}
                >
                  View details
                </button>
              )}
            </div>

            {canCancelPending && (
              <button
                type="button"
                className="payment-text-action payment-cancel-action"
                disabled={busy === booking.id}
                onClick={() => setCancelTarget(pendingPayment)}
              >
                Cancel checkout
              </button>
            )}

            {actionNote && <p className="payment-action-note">{actionNote}</p>}
          </div>
        </div>
      </article>
    );
  };

  const Container = embedded ? "div" : "main";
  const historyShown = filteredHistory.slice(0, historyLimit);
  const showAttention = filter === "all" || filter === "attention";
  const showUpcoming = filter === "all" || filter === "upcoming";
  const showHistory = filter === "all" || filter === "history";

  return (
    <Container
      className={
        embedded
          ? "tenant-payments tenant-payments--embedded"
          : "container content-page tenant-payments"
      }
    >
      {!embedded && (
        <header className="tenant-payments-heading">
          <h1>Rental payments</h1>
          <p>
            Online checkout stays open until your move-in date. After move-in, settle any
            overdue balance directly with the property owner.
          </p>
        </header>
      )}
      {error && <p className="payment-feedback payment-feedback--error" role="alert">{error}</p>}
      {notice && <p className="payment-feedback" role="status">{notice}</p>}
      {data.xenditVerificationPending &&
        new URLSearchParams(window.location.search).get("payment") === "return" && (
          <p className="payment-feedback" role="status">
            We are still verifying your Xendit payment. Your booking will show as paid only after Xendit confirms the transaction.
          </p>
        )}

      <section className="payment-summary" aria-label="Payment summary">
        <article className="payment-summary-card payment-summary-card--due">
          <span>Amount due</span>
          <strong>{money(totalDue)}</strong>
          <small>Total unpaid rent</small>
        </article>
        <article className="payment-summary-card payment-summary-card--overdue">
          <span>Overdue</span>
          <strong>{money(totalOverdue)}</strong>
          <small>Included in amount due</small>
        </article>
        <article className="payment-summary-card payment-summary-card--paid">
          <span>Paid</span>
          <strong>{money(totalPaid)}</strong>
          <small>Confirmed payments</small>
        </article>
      </section>

      <nav className="payment-quick-filters" aria-label="Jump to payment section">
        <button
          type="button"
          className={`payment-quick-filter${filter === "all" ? " is-active" : ""}`}
          aria-pressed={filter === "all"}
          onClick={() => setFilter("all")}
        >
          All
        </button>
        <button
          type="button"
          className={`payment-quick-filter${filter === "attention" ? " is-active" : ""}`}
          aria-pressed={filter === "attention"}
          onClick={() => setFilter("attention")}
        >
          Needs attention ({filterCounts.attention})
        </button>
        <button
          type="button"
          className={`payment-quick-filter${filter === "upcoming" ? " is-active" : ""}`}
          aria-pressed={filter === "upcoming"}
          onClick={() => setFilter("upcoming")}
        >
          Upcoming ({filterCounts.upcoming})
        </button>
        <button
          type="button"
          className={`payment-quick-filter${filter === "history" ? " is-active" : ""}`}
          aria-pressed={filter === "history"}
          onClick={() => setFilter("history")}
        >
          History ({filterCounts.history})
        </button>
      </nav>

      {totalDue <= 0 && (
        <div className="payment-caught-up" role="status">
          <span aria-hidden="true">✓</span>
          <div>
            <strong>You’re all caught up</strong>
            <p>You have no unpaid move-in rent at this time.</p>
          </div>
        </div>
      )}

      {showAttention && (
        <>
        <section
          className="payment-section"
          id="payment-section-attention"
          aria-labelledby="needs-attention-heading"
        >
          <div className="payment-section-heading">
            <div>
              <span className="payment-section-eyebrow">Past-due balances</span>
              <h2 id="needs-attention-heading">Needs attention</h2>
            </div>
            <span className="payment-section-count">{overdueBookings.length}</span>
          </div>
          {overdueBookings.length ? (
            <>
              <p className="payment-section-guidance">
                Payments past their due date appear here. Online checkout stays open until the
                move-in date; after that, report an in-person cash settlement to the property
                team for confirmation.
              </p>
              <div className="payment-obligation-list">
                {overdueBookings.map((booking) => renderObligation(booking, "overdue"))}
              </div>
            </>
          ) : (
            <p className="payment-section-empty">No overdue payments.</p>
          )}
        </section>
        {cancelledUnpaidBookings.length > 0 && (
          <section className="payment-section" aria-labelledby="cancelled-unpaid-heading">
            <div className="payment-section-heading">
              <div><span className="payment-section-eyebrow">Past the grace period</span><h2 id="cancelled-unpaid-heading">Canceled unpaid bookings</h2></div>
              <span className="payment-section-count">{cancelledUnpaidBookings.length}</span>
            </div>
            <div className="payment-obligation-list">
              {cancelledUnpaidBookings.map((booking) => renderObligation(booking, "cancelled"))}
            </div>
          </section>
        )}
        </>
      )}

      {showUpcoming && (
        <section
          className="payment-section"
          id="payment-section-upcoming"
          aria-labelledby="upcoming-payments-heading"
        >
          <div className="payment-section-heading">
            <div>
              <span className="payment-section-eyebrow">Before move-in</span>
              <h2 id="upcoming-payments-heading">Upcoming payments</h2>
            </div>
            <span className="payment-section-count">{upcomingBookings.length}</span>
          </div>
          {upcomingBookings.length ? (
            <>
              <p className="payment-section-guidance">
                Online checkout is available until each move-in date. You can also pay the
                property owner or authorized staff in person.
              </p>
              <div className="payment-obligation-list">
                {upcomingBookings.map((booking) => renderObligation(booking, "upcoming"))}
              </div>
            </>
          ) : (
            <p className="payment-section-empty">No upcoming unpaid payments.</p>
          )}
        </section>
      )}

      {showHistory && (
        <section
          className="payment-section payment-history"
          id="payment-section-history"
          aria-labelledby="payment-history-heading"
        >
          <div className="payment-section-heading">
            <div>
              <span className="payment-section-eyebrow">Settled transactions</span>
              <h2 id="payment-history-heading">Payment history</h2>
            </div>
            <span className="payment-section-count">{paymentHistory.length}</span>
          </div>

          <div className="payment-history-controls">
            <label className="payment-history-search">
              <span className="visually-hidden">Search payment history</span>
              <input
                type="search"
                value={historyQuery}
                placeholder="Search property or room"
                onChange={(event) => {
                  setHistoryQuery(event.target.value);
                  setHistoryLimit(5);
                }}
              />
            </label>
          </div>

          {historyShown.length ? (
            <div className="payment-history-list">
              {historyShown.map((payment) => (
                <article className="payment-history-row" key={payment.id}>
                  <div className="payment-history-property">
                    <strong>{payment.property || `Accommodation booking #${payment.booking_id}`}</strong>
                    <span>{payment.room || "Property rental"} <span aria-hidden="true">·</span> {formatDate(payment.paid_date || payment.paid_at || payment.created_at)}</span>
                  </div>
                  <div className="payment-history-method">
                    <span>
                      {methodLabel(payment.method)}
                      {payment.reference_number && (
                        <>
                          {" "}<span aria-hidden="true">·</span>{" "}
                          <span title={payment.reference_number}>
                            Ref {shortReference(payment.reference_number)}
                          </span>
                        </>
                      )}
                    </span>
                    <span className={`payment-status status-${payment.status}`}>{statusLabel(payment.status)}</span>
                  </div>
                  <strong className="payment-history-amount">{money(payment.amount)}</strong>
                  <div className="payment-history-actions">
                    {payment.status === "paid" && payment.receipt_number && (
                      <button type="button" className="btn btn-line btn-sm payment-receipt-link" onClick={() => viewReceipt(payment)}>
                        View receipt
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="payment-section-empty">
              {paymentHistory.length
                ? "No transactions match this search or filter."
                : "No completed or previous transactions yet."}
            </p>
          )}
          {filteredHistory.length > historyShown.length && (
            <button
              type="button"
              className="btn btn-line btn-sm payment-history-more"
              onClick={() => setHistoryLimit((limit) => limit + 5)}
            >
              Show more payments
            </button>
          )}
          {historyLimit > 5 && filteredHistory.length > 5 && (
            <button type="button" className="payment-text-action payment-history-less" onClick={() => setHistoryLimit(5)}>
              Show fewer
            </button>
          )}
        </section>
      )}

      {methodBooking && (
        <div
          className="dash-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="seeker-pay-method-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setMethodBooking(null);
          }}
        >
          <article className="dash-modal-card">
            <header className="dash-modal-head">
              <div>
                <span className="eyebrow">Pay now</span>
                <h2 id="seeker-pay-method-title">{methodBooking.property || "Accommodation"}</h2>
                <p className="muted">
                  {methodBooking.room || "Property rental"} · {money(methodBooking.amount_due)} due
                </p>
              </div>
              <button
                type="button"
                className="dash-modal-close"
                onClick={() => setMethodBooking(null)}
                aria-label="Close payment options"
              >
                ×
              </button>
            </header>
            <div className="dash-modal-body">
              <div className="payment-method-options">
                <button
                  type="button"
                  className="payment-method-option"
                  disabled={busy === methodBooking.id}
                  onClick={() => {
                    const booking = methodBooking;
                    setMethodBooking(null);
                    pay(booking, "xendit");
                  }}
                >
                  <span className="payment-method-option-label">Pay online</span>
                  <span className="payment-method-option-note">
                    Secure Xendit checkout · available until {formatDate(methodBooking.move_in)}
                  </span>
                </button>
                <button
                  type="button"
                  className="payment-method-option"
                  disabled={busy === methodBooking.id}
                  onClick={() => {
                    const booking = methodBooking;
                    setMethodBooking(null);
                    pay(booking, "cash");
                  }}
                >
                  <span className="payment-method-option-label">Pay cash</span>
                  <span className="payment-method-option-note">
                    Pay the property owner or authorized staff in person.
                  </span>
                </button>
              </div>
              <p className="payment-method-available">
                Online checkout is available only before the move-in date.
              </p>
              <div className="dash-modal-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMethodBooking(null)}>
                  Cancel
                </button>
              </div>
            </div>
          </article>
        </div>
      )}

      {messageBooking && (
        <div
          className="dash-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="seeker-message-owner-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setMessageBooking(null);
          }}
        >
          <article className="dash-modal-card">
            <header className="dash-modal-head">
              <div>
                <span className="eyebrow">Message owner</span>
                <h2 id="seeker-message-owner-title">Contact the property team</h2>
                <p className="muted">
                  {messageBooking.property || "Accommodation"}
                  {messageBooking.room ? ` · ${messageBooking.room}` : " · Property rental"}
                </p>
              </div>
              <button
                type="button"
                className="dash-modal-close"
                onClick={() => setMessageBooking(null)}
                aria-label="Close message owner form"
              >
                ×
              </button>
            </header>
            <form className="dash-modal-body" onSubmit={sendOwnerMessage}>
              {messageError && (
                <p className="payment-feedback payment-feedback--error" role="alert">{messageError}</p>
              )}
              <label className="field">
                <span>Message</span>
                <textarea
                  rows={5}
                  maxLength={1500}
                  value={messageText}
                  onChange={(event) => setMessageText(event.target.value)}
                  required
                />
              </label>
              <p className="payment-method-available">
                Sending as {user?.name || "your account"} · {user?.email || "your account email"}
              </p>
              <div className="dash-modal-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMessageBooking(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-dark btn-sm" disabled={messageBusy}>
                  {messageBusy ? "Sending…" : "Send message"}
                </button>
              </div>
            </form>
          </article>
        </div>
      )}

      {cancelTarget && (
        <div
          className="dash-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="seeker-cancel-checkout-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCancelTarget(null);
          }}
        >
          <article className="dash-modal-card">
            <header className="dash-modal-head">
              <div>
                <span className="eyebrow">Cancel checkout</span>
                <h2 id="seeker-cancel-checkout-title">Close this checkout?</h2>
                <p className="muted">
                  {cancelTarget.property || "Accommodation"} · {money(cancelTarget.amount)}
                </p>
              </div>
              <button
                type="button"
                className="dash-modal-close"
                onClick={() => setCancelTarget(null)}
                aria-label="Close cancel checkout confirmation"
              >
                ×
              </button>
            </header>
            <div className="dash-modal-body">
              <p className="payment-cancel-copy">
                This {methodLabel(cancelTarget.method)} checkout will be closed. You can start a
                new payment after it is canceled.
              </p>
              <div className="dash-modal-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCancelTarget(null)}>
                  Keep checkout
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={busy === cancelTarget.booking_id}
                  onClick={confirmCancelCheckout}
                >
                  Cancel checkout
                </button>
              </div>
            </div>
          </article>
        </div>
      )}

      {detailBooking && (
        <div
          className="dash-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="seeker-booking-detail-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDetailBooking(null);
          }}
        >
          <article className="dash-modal-card">
            <header className="dash-modal-head">
              <div>
                <span className="eyebrow">Booking request #{detailBooking.id}</span>
                <h2 id="seeker-booking-detail-title">{user?.name || "Your booking"}</h2>
                <p className="muted">
                  {detailBooking.property || "Accommodation"}
                  {detailBooking.room ? ` · ${detailBooking.room}` : " · Property rental"}
                </p>
              </div>
              <button
                type="button"
                className="dash-modal-close"
                onClick={() => setDetailBooking(null)}
                aria-label="Close booking details"
              >
                ×
              </button>
            </header>
            <div className="dash-modal-body">
              <div className="req-detail-status">
                <StatusBadge status={detailBooking.status} />
                <small>Move-in {formatDate(detailBooking.move_in)}</small>
              </div>
              <dl className="req-detail-grid">
                <div><dt>Seeker</dt><dd>{user?.name || "—"}</dd></div>
                <div><dt>Email</dt><dd>{user?.email || "—"}</dd></div>
                <div><dt>Property</dt><dd>{detailBooking.property || "Accommodation"}</dd></div>
                <div><dt>Room</dt><dd>{detailBooking.room || "Property rental"}</dd></div>
                <div><dt>Booking</dt><dd>#{detailBooking.id}</dd></div>
                <div><dt>Payment</dt><dd>Full rent before move-in</dd></div>
                <div><dt>Move-in date</dt><dd>{formatDate(detailBooking.move_in)}</dd></div>
                <div><dt>Total rent</dt><dd>{money(detailBooking.rental_total)}</dd></div>
                <div><dt>Amount due</dt><dd>{money(detailBooking.amount_due)}</dd></div>
                <div><dt>Payment due</dt><dd>{formatDate(detailBooking.due_date)} · before move-in</dd></div>
                <div><dt>Payment status</dt><dd>{statusLabel(detailBooking.payment_status)}</dd></div>
                <div><dt>Payment availability</dt><dd>{detailBooking.can_pay ? "Available" : unavailableMessage(detailBooking)}</dd></div>
              </dl>
              <div className="dash-modal-actions">
                <button type="button" className="btn btn-line btn-sm" onClick={() => setDetailBooking(null)}>
                  Close
                </button>
              </div>
            </div>
          </article>
        </div>
      )}

      {receiptState && (
        <div
          className="dash-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="seeker-payment-detail-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setReceiptState(null);
          }}
        >
          <article className="dash-modal-card">
            <header className="dash-modal-head">
              <div>
                <span className="eyebrow">Payment #{receiptState.payment.id}</span>
                <h2 id="seeker-payment-detail-title">
                  {receiptState.details?.tenant || receiptState.payment.tenant || user?.name || "Payment receipt"}
                </h2>
                <p className="muted">
                  {receiptState.details?.accommodation || receiptState.payment.property || "Accommodation"}
                  {receiptState.payment.room ? ` · ${receiptState.payment.room}` : " · Property rental"}
                </p>
              </div>
              <button
                type="button"
                className="dash-modal-close"
                onClick={() => setReceiptState(null)}
                aria-label="Close payment receipt"
              >
                ×
              </button>
            </header>
            <div className="dash-modal-body">
              <div className="pay-detail-status">
                <StatusBadge status={receiptState.payment.status} />
                {receiptState.payment.due_status === "overdue" && receiptState.payment.status !== "paid" && (
                  <StatusBadge status="overdue" />
                )}
                <small>Full rent · before move-in</small>
              </div>
              {receiptState.error ? (
                <p className="payment-feedback payment-feedback--error" role="alert">{receiptState.error}</p>
              ) : !receiptState.details ? (
                <p className="payment-section-empty">Loading receipt…</p>
              ) : (
                <>
                  <dl className="req-detail-grid">
                    <div><dt>Seeker</dt><dd>{receiptState.details.tenant || receiptState.payment.tenant || "—"}</dd></div>
                    <div><dt>Email</dt><dd>{receiptState.payment.tenant_email || "—"}</dd></div>
                    <div><dt>Property</dt><dd>{receiptState.details.accommodation || receiptState.payment.property || "Accommodation"}</dd></div>
                    <div><dt>Room</dt><dd>{receiptState.payment.room || "Property rental"}</dd></div>
                    <div><dt>Booking</dt><dd>#{receiptState.payment.booking_id}</dd></div>
                    <div><dt>Payment</dt><dd>Full rent before move-in</dd></div>
                    <div><dt>Amount due</dt><dd>{money(receiptState.payment.amount_due)}</dd></div>
                    <div><dt>Amount paid</dt><dd>{money(receiptState.payment.amount_paid || receiptState.payment.amount)}</dd></div>
                    <div><dt>Remaining balance</dt><dd>{money(receiptState.payment.balance)}</dd></div>
                    <div><dt>Payment method</dt><dd>{methodLabel(receiptState.details.method || receiptState.payment.method)}</dd></div>
                    <div><dt>Reference number</dt><dd className="pay-reference">{receiptState.details.payment_reference || receiptState.payment.reference_number || "—"}</dd></div>
                    <div><dt>Due date</dt><dd>{formatDate(receiptState.details.due_date || receiptState.payment.due_date)}</dd></div>
                    <div><dt>Transaction date</dt><dd>{formatDate(receiptState.details.payment_date || receiptState.payment.paid_date || receiptState.payment.paid_at || receiptState.payment.created_at)}</dd></div>
                    <div><dt>Receipt number</dt><dd>{receiptState.details.receipt_number || receiptState.payment.receipt_number || "Not issued"}</dd></div>
                  </dl>
                  <p className="pay-detail-note">
                    This receipt reflects a confirmed payment. Online payments are recorded only after provider verification.
                  </p>
                </>
              )}
              <div className="dash-modal-actions">
                {receiptState.details && receiptState.payment.status === "paid" && (
                  <a className="btn btn-line btn-sm" href={`/api/payments/${receiptState.payment.id}/receipt/?download=1`}>
                    Download receipt
                  </a>
                )}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReceiptState(null)}>
                  Close
                </button>
              </div>
            </div>
          </article>
        </div>
      )}
    </Container>
  );
}
