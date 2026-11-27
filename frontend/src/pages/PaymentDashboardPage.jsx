import "./PaymentDashboardPage.css";
import { useEffect, useState } from "react";
import { api } from "../services/api.js";

export default function PaymentDashboardPage({ user, embedded = false }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(0);
  const load = () =>
    api("/api/payments/")
      .then(setData)
      .catch((loadError) => setError(loadError.message));

  useEffect(() => {
    if (user?.role === "seeker") load();
  }, [user?.id]);

  if (user?.role !== "seeker") {
    return (
      <main className="container content-page">
        <h1>Rental payments</h1>
        <p>Sign in with a seeker account to see your payment schedules.</p>
      </main>
    );
  }

  if (!data) {
    const loadingMessage = error || "Loading payment schedules…";
    return embedded ? (
      <div className="page-loading">{loadingMessage}</div>
    ) : (
      <main className="page-loading">{loadingMessage}</main>
    );
  }

  const pay = async (schedule, method) => {
    setBusy(schedule.id);
    setError("");
    try {
      const result = await api(`/api/payments/schedules/${schedule.id}/${method}/`, {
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
        const paid = booking.schedule
          .filter((schedule) => schedule.status === "paid")
          .reduce((total, schedule) => total + Number(schedule.amount_due), 0);
        const next = booking.schedule.find((schedule) => schedule.status !== "paid");
        return (
          <section className="panel payment-booking" key={booking.id}>
            <h2>{booking.property}</h2>
            <p>
              Total rent ₱{Number(booking.rental_total).toLocaleString()} · Paid ₱
              {paid.toLocaleString()} · Remaining ₱
              {Math.max(0, Number(booking.rental_total) - paid).toLocaleString()}
            </p>
            <p>
              {booking.schedule.filter((schedule) => schedule.status === "paid").length} of{" "}
              {booking.schedule.length} installments paid · Payment status:{" "}
              {booking.payment_status.replace("_", " ")} · Next due {next?.due_date || "None"}
            </p>
            {booking.schedule.map((schedule) => (
              <article
                className={`installment-card status-${schedule.status}`}
                key={schedule.id}
              >
                <div>
                  <strong>Installment {schedule.installment_number}</strong>
                  <span>₱{Number(schedule.amount_due).toLocaleString()}</span>
                  <small>
                    Due {schedule.due_date} · {schedule.status}
                  </small>
                </div>
                {schedule.id === next?.id && schedule.status !== "paid" && (
                  <div className="installment-actions">
                    <button
                      disabled={busy === schedule.id}
                      onClick={() => pay(schedule, "cash")}
                    >
                      Pay cash
                    </button>
                    <button
                      className="btn btn-dark btn-sm"
                      disabled={busy === schedule.id}
                      onClick={() => pay(schedule, "paymongo")}
                    >
                      Pay online
                    </button>
                  </div>
                )}
              </article>
            ))}
          </section>
        );
      })}
      <section className="panel">
        <h2>Payment history</h2>
        {data.payments.map((payment) => (
          <article className="payment-history-row" key={payment.id}>
            <span>
              {payment.reference_number} · Installment {payment.installment_number}
            </span>
            <span>
              ₱{Number(payment.amount).toLocaleString()} · {payment.method} · {payment.status}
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
