import "./RentalPricingEditor.css";
import { useEffect, useState } from "react";
import { api } from "../../services/api.js";

const PERIOD_LABELS = { daily: "Daily", weekly: "Weekly", monthly: "Monthly" };
const DUE_LABELS = {
  before_move_in: "First due before move-in",
  on_move_in: "First due on move-in",
};

export default function RentalPricingEditor({ property }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const load = () =>
    api(`/api/properties/${property.id}/pricing/`)
      .then((data) => setRows(data.pricing))
      .catch((loadError) => setError(loadError.message));

  useEffect(() => {
    load();
  }, [property.id]);

  const submit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    setSaving(true);
    setError("");
    const body = Object.fromEntries(new FormData(form));
    body.room = body.room || null;
    try {
      await api(`/api/properties/${property.id}/pricing/`, {
        method: "POST",
        body,
      });
      form.reset();
      await load();
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setSaving(false);
    }
  };

  const deactivate = async (id) => {
    try {
      await api(`/api/properties/${property.id}/pricing/`, {
        method: "DELETE",
        body: { id },
      });
      await load();
    } catch (deactivateError) {
      setError(deactivateError.message);
    }
  };

  return (
    <section className="rental-pricing-editor">
      <div className="pricing-heading">
        <h3>Rental prices</h3>
        <p>
          Rates are stored in PHP per rental period. A whole-property rate is used
          for entire-house bookings and shown on the public listing. Room bookings
          use that room&apos;s own rate, or the room&apos;s monthly price when no
          rate is set. Dormitory totals multiply the rate by the number of
          occupants; boarding house and apartment rates apply once per booking.
        </p>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="pricing-list">
        {rows.length ? (
          rows.map((row) => (
            <div className="pricing-row" key={row.id}>
              <span>
                <strong>
                  {row.room
                    ? property.room_list.find((room) => room.id === row.room)?.label
                    : "Whole property"}
                </strong>{" "}
                · {PERIOD_LABELS[row.period] || row.period} · ₱
                {Number(row.price).toLocaleString()} per period · minimum{" "}
                {row.minimum_duration} period{row.minimum_duration === 1 ? "" : "s"} ·{" "}
                {DUE_LABELS[row.first_installment_due] || row.first_installment_due}
              </span>
              <button
                type="button"
                className="btn btn-line btn-sm"
                onClick={() => deactivate(row.id)}
              >
                Deactivate
              </button>
            </div>
          ))
        ) : (
          <p className="empty">No active rates yet.</p>
        )}
      </div>
      <form className="pricing-form" onSubmit={submit}>
        <label>
          Rate applies to
          <select name="room" defaultValue="">
            <option value="">Whole property (entire-house bookings)</option>
            {property.room_list.map((room) => (
              <option key={room.id} value={room.id}>
                {room.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Rental period
          <select name="period" defaultValue="monthly" required>
            <option value="monthly">Monthly</option>
            <option value="weekly">Weekly</option>
            <option value="daily">Daily</option>
          </select>
        </label>
        <label>
          Price per period (PHP)
          <input
            name="price"
            type="number"
            min="0.01"
            step="0.01"
            inputMode="decimal"
            placeholder="e.g. 4500"
            required
          />
        </label>
        <label>
          Minimum rental periods
          <input
            name="minimum_duration"
            type="number"
            min="1"
            max="24"
            step="1"
            defaultValue="1"
            required
          />
          <small>The booking must last at least this many periods.</small>
        </label>
        <label>
          First installment
          <select name="first_installment_due" defaultValue="before_move_in">
            <option value="before_move_in">First due before move-in</option>
            <option value="on_move_in">First due on move-in</option>
          </select>
        </label>
        <button className="btn btn-sand" disabled={saving}>
          {saving ? "Saving…" : "Add rate"}
        </button>
      </form>
    </section>
  );
}
