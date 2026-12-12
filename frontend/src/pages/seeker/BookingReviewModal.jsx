import "./BookingReviewModal.css";
import { useEffect, useState } from "react";
import { api } from "../../services/api.js";
import Notice from "../../components/common/Notice.jsx";

const TAGS = [
  "Reliable Wi-Fi",
  "Fair utility rates",
  "Safe & quiet area",
  "Responsive landlord",
  "Clean common areas",
  "Good water pressure",
  "Near transport",
  "Secure locks",
];

const CATEGORIES = [
  { key: "cleanliness_rating", label: "Cleanliness & Maintenance" },
  { key: "accuracy_rating", label: "Accuracy of Listing" },
  { key: "communication_rating", label: "Landlord / Caretaker Communication" },
  { key: "location_rating", label: "Location & Safety" },
  { key: "value_rating", label: "Value for Money" },
];

const EMPTY_FORM = {
  overall_rating: 0,
  cleanliness_rating: 0,
  accuracy_rating: 0,
  communication_rating: 0,
  location_rating: 0,
  value_rating: 0,
  tags: [],
  comment: "",
};

function Stars({ value, onChange, label, small = false }) {
  return (
    <div
      className={`review-stars${small ? " review-stars--sm" : ""}`}
      role="group"
      aria-label={label}
    >
      {[1, 2, 3, 4, 5].map((score) => (
        <button
          key={score}
          type="button"
          className={score <= value ? "on" : ""}
          aria-label={`${score} of 5`}
          aria-pressed={score === value}
          onClick={() => onChange(score)}
        >
          ★
        </button>
      ))}
    </div>
  );
}

function formatDate(value) {
  if (!value) return "—";
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
}

function initialForm(review) {
  if (!review) return EMPTY_FORM;
  return {
    overall_rating: review.overall_rating || 0,
    cleanliness_rating: review.cleanliness_rating || 0,
    accuracy_rating: review.accuracy_rating || 0,
    communication_rating: review.communication_rating || 0,
    location_rating: review.location_rating || 0,
    value_rating: review.value_rating || 0,
    tags: Array.isArray(review.tags) ? review.tags : [],
    comment: review.comment || "",
  };
}

function BookingReviewModal({ booking, onClose, onSaved }) {
  const existing = booking.review;
  const [form, setForm] = useState(() => initialForm(existing));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const setScore = (key, score) => setForm((current) => ({ ...current, [key]: score }));

  const toggleTag = (tag) =>
    setForm((current) => ({
      ...current,
      tags: current.tags.includes(tag)
        ? current.tags.filter((item) => item !== tag)
        : [...current.tags, tag],
    }));

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (!form.overall_rating) {
      setError("Choose an overall rating from 1 to 5.");
      return;
    }
    const missing = CATEGORIES.find((category) => !form[category.key]);
    if (missing) {
      setError(`Add a rating for ${missing.label}.`);
      return;
    }
    setBusy(true);
    try {
      const payload = {
        overall_rating: form.overall_rating,
        cleanliness_rating: form.cleanliness_rating,
        accuracy_rating: form.accuracy_rating,
        communication_rating: form.communication_rating,
        location_rating: form.location_rating,
        value_rating: form.value_rating,
        tags: form.tags,
        comment: form.comment.trim(),
      };
      const result = existing
        ? await api(`/api/reviews/${existing.id}/`, { method: "PUT", body: payload })
        : await api("/api/reviews/", {
            method: "POST",
            body: { booking_id: booking.id, ...payload },
          });
      onSaved(result.review);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="review-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="review-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-modal-title"
      >
        <header className="review-modal-head">
          <div>
            <span className="eyebrow">{existing ? "Update your review" : "Verified stay"}</span>
            <h2 id="review-modal-title">{existing ? "Edit your review" : "Rate your stay"}</h2>
            <p className="review-modal-property">
              <strong>{booking.property}</strong>
              <span>
                {booking.space} · {formatDate(booking.move_in)} – {formatDate(booking.rental_end)}
              </span>
            </p>
          </div>
          <button type="button" className="review-modal-close" onClick={onClose} aria-label="Close review form">
            ×
          </button>
        </header>

        <form className="review-modal-form" onSubmit={submit}>
          <Notice error={Boolean(error)}>{error}</Notice>

          <section className="review-overall">
            <div>
              <h3>Overall Experience</h3>
              <p>How was the stay from check-in to checkout?</p>
            </div>
            <Stars
              value={form.overall_rating}
              onChange={(score) => setScore("overall_rating", score)}
              label="Overall experience rating"
            />
          </section>

          <section className="review-categories">
            <h3>Category ratings</h3>
            {CATEGORIES.map((category) => (
              <div className="review-category-row" key={category.key}>
                <span>{category.label}</span>
                <Stars
                  small
                  value={form[category.key]}
                  onChange={(score) => setScore(category.key, score)}
                  label={`${category.label} rating`}
                />
              </div>
            ))}
          </section>

          <section className="review-tags-section">
            <h3>Quick tags</h3>
            <p>Optional. Tap anything that matched your stay.</p>
            <div className="review-tags">
              {TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`review-tag${form.tags.includes(tag) ? " on" : ""}`}
                  aria-pressed={form.tags.includes(tag)}
                  onClick={() => toggleTag(tag)}
                >
                  {tag}
                </button>
              ))}
            </div>
          </section>

          <label className="review-comment">
            <span>Written comment (optional)</span>
            <textarea
              rows="4"
              maxLength="2000"
              value={form.comment}
              onChange={(event) => setForm((current) => ({ ...current, comment: event.target.value }))}
              placeholder="Tell future renters about the room, utilities, or landlord."
            />
          </label>

          <div className="review-modal-actions">
            <button type="button" className="btn btn-line" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button className="btn btn-accent" disabled={busy}>
              {busy ? "Saving…" : existing ? "Update review" : "Submit review"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default BookingReviewModal;
