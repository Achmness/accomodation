import { formatDay } from "../../components/seeker/SeekerShared.jsx";

export default function SeekerExtensionModal({
  booking,
  onClose,
  error,
  months,
  setMonths,
  note,
  setNote,
  busy,
  onSubmit,
}) {
  if (!booking) return null;
  return (
    <div
      className="dash-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="seeker-extension-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <article className="dash-modal-card">
        <header className="dash-modal-head">
          <div>
            <span className="eyebrow">Rental extension</span>
            <h2 id="seeker-extension-title">{booking.property}</h2>
            <p className="muted">
              Current rental ends {formatDay(booking.rental_end)}
            </p>
          </div>
          <button
            type="button"
            className="dash-modal-close"
            onClick={onClose}
            aria-label="Close extension request"
          >
            ×
          </button>
        </header>
        <form className="dash-modal-body" onSubmit={onSubmit}>
          {error && (
            <p className="payment-feedback payment-feedback--error" role="alert">
              {error}
            </p>
          )}
          <p className="payment-method-available">
            Extension is subject to the property team's approval. Once approved, pay the
            extension rent before the new period begins to keep your space.
          </p>
          <label className="field">
            <span>Additional months</span>
            <input
              type="number"
              min="1"
              max="24"
              step="1"
              value={months}
              onChange={(event) => setMonths(event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Note to the property team (optional)</span>
            <textarea
              rows={3}
              maxLength={500}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <div className="dash-modal-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onClose}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-dark btn-sm" disabled={busy}>
              {busy ? "Requesting…" : "Request extension"}
            </button>
          </div>
        </form>
      </article>
    </div>
  );
}
