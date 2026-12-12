import { manilaDate, money } from "./paymentUtils.js";

// Cash settlement modal. Only rendered for rows the server marks confirmable;
// online payments are never offered here.
export default function CashConfirmationModal({
  payment,
  amountReceived,
  onAmountChange,
  paymentDate,
  onPaymentDateChange,
  amountError,
  serverError,
  busy,
  canSubmit,
  onSubmit,
  onClose,
}) {
  if (!payment) return null;

  return (
    <div
      className="dash-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cash-confirm-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <article className="dash-modal-card">
        <header className="dash-modal-head">
          <div>
            <span className="eyebrow">Cash settlement</span>
            <h2 id="cash-confirm-title">Confirm cash received</h2>
            <p className="muted">
              {payment.tenant} · {payment.property}
            </p>
          </div>
          <button
            type="button"
            className="dash-modal-close"
            onClick={onClose}
            aria-label="Close cash confirmation"
          >
            ×
          </button>
        </header>
        <form className="dash-modal-body" onSubmit={onSubmit}>
          {(serverError || amountError) && (
            <p
              id="cash-confirm-error"
              className="payment-feedback payment-feedback--error"
              role="alert"
            >
              {serverError || amountError}
            </p>
          )}
          <p className="pay-detail-note">
            Confirm only after receiving the full outstanding balance of{" "}
            <strong>{money(payment.balance)}</strong>. Partial cash settlements are not supported.
          </p>
          <label className="field">
            <span>Actual amount received (₱)</span>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={amountReceived}
              onChange={(event) => onAmountChange(event.target.value)}
              aria-invalid={amountError ? "true" : undefined}
              aria-describedby={amountError ? "cash-confirm-error" : undefined}
              required
            />
          </label>
          <label className="field">
            <span>Payment date</span>
            <input
              type="date"
              max={manilaDate(new Date())}
              value={paymentDate}
              onChange={(event) => onPaymentDateChange(event.target.value)}
              required
            />
          </label>
          <div className="dash-modal-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-accent btn-sm pay-cash-confirm"
              disabled={busy || !canSubmit}
            >
              {busy ? "Confirming…" : "Confirm full payment"}
            </button>
          </div>
        </form>
      </article>
    </div>
  );
}
