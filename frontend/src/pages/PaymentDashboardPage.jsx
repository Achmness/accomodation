import "./PaymentDashboardPage.css";
import { useEffect, useState } from "react";
import { api } from "../services/api.js";

const money = (value) => `₱${Number(value || 0).toLocaleString()}`;
const statusLabel = (value) => String(value || "unpaid").replaceAll("_", " ");

export default function PaymentDashboardPage({ user, embedded = false }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(0);
  const load = () =>
    api("/api/payments/")
      .then((payload) => {
        setData({
          bookings: Array.isArray(payload?.bookings) ? payload.bookings : [],
          payments: Array.isArray(payload?.payments) ? payload.payments : [],
        });
        setError("");
      })
      .catch((loadError) => setError(loadError.message));

  useEffect(() => {
    if (user?.role !== "seeker") return undefined;
    load();
    // Approval and webhook updates can land while this tab is open.
    const refresh = () => {
      if (document.visibilityState === "visible") load();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [user?.id]);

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

  const pay = async (booking, method) => {
    setBusy(booking.id);
    setError("");
    try {
      const result = await api(`/api/payments/bookings/${booking.id}/${method}/`, {
        method: "POST",
        body: {},
      });
      if (method === "paymongo") {
        location.assign(result.checkout_url);
      } else {
        await load();
        setError("Cash payment is pending. Pay the property owner or authorized staff in person.");
      }
    } catch (paymentError) {
      setError(paymentError.message);
    } finally {
      setBusy(0);
    }
  };

  const unavailableMessage = (booking) => {
    if (booking.status !== "approved") {
      return "Payment opens once the property owner approves this booking.";
    }
    if (booking.payment_status === "overdue") {
      return "The move-in date has passed. Contact the property owner about this payment.";
    }
    return "This payment is not available right now.";
  };

  const Container = embedded ? "div" : "main";

  return (
    <Container
      className={
        embedded
          ? "tenant-payments tenant-payments--embedded"
          : "container content-page tenant-payments"
      }
    >
      {!embedded && <h1>Rental payments</h1>}
      {error && <p role="status">{error}</p>}
      {data.bookings.map((booking) => {
        const paid = booking.payment_status === "paid";
        return (
          <section className="panel payment-booking" key={booking.id}>
            <header className="payment-booking-head">
              <div>
                <h2>{booking.property}</h2>
                <p className="muted">
                  {booking.room || "Property rental"} · Move-in {booking.move_in}
                </p>
              </div>
              <span className={`payment-status status-${booking.payment_status}`}>
                {statusLabel(booking.payment_status)}
              </span>
            </header>

            <article className={`move-in-payment status-${booking.payment_status}`}>
              <div className="move-in-payment-amount">
                <span>{paid ? "Rent paid" : "Full rent due"}</span>
                <strong>{money(booking.amount_due)}</strong>
                <small>Due {booking.due_date} · before move-in</small>
              </div>
              <div className="move-in-payment-actions">
                {paid ? (
                  <p>Paid in full. Your receipt is in the payment history below.</p>
                ) : booking.can_pay ? (
                  <>
                    <button
                      disabled={busy === booking.id}
                      onClick={() => pay(booking, "cash")}
                    >
                      Pay cash
                    </button>
                    <button
                      className="btn btn-dark btn-sm"
                      disabled={busy === booking.id}
                      onClick={() => pay(booking, "paymongo")}
                    >
                      Pay online
                    </button>
                  </>
                ) : (
                  <p>{unavailableMessage(booking)}</p>
                )}
              </div>
            </article>
          </section>
        );
      })}
      {!data.bookings.length && (
        <section className="panel">
          <p className="empty">
            No move-in payments yet. Approved bookings will appear here.
          </p>
        </section>
      )}
      <section className="panel">
        <h2>Payment history</h2>
        {data.payments.map((payment) => (
          <article className="payment-history-row" key={payment.id}>
            <span>
              {payment.reference_number} · {payment.property}
            </span>
            <span>
              {money(payment.amount)} · {payment.method} · {payment.status}
            </span>
            {payment.status === "paid" && (
              <a href={`/api/payments/${payment.id}/receipt/?download=1`}>
                Download receipt
              </a>
            )}
            {payment.method === "paymongo" && payment.status === "pending" && (
              <button
                onClick={async () => {
                  try {
                    await api(`/api/payments/${payment.id}/expire/`, {
                      method: "POST",
                      body: {},
                    });
                    await load();
                  } catch (expireError) {
                    setError(expireError.message);
                  }
                }}
              >
                Cancel checkout
              </button>
            )}
          </article>
        ))}
        {!data.payments.length && <p>No payments yet.</p>}
      </section>
    </Container>
  );
}
