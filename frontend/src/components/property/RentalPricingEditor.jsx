import "./RentalPricingEditor.css";
import { useState } from "react";
import { api } from "../../services/api.js";

export default function RentalPricingEditor({ property }) {
  const [prices, setPrices] = useState(() =>
    Object.fromEntries(
      (property.room_list || []).map((room) => [room.id, room.price ?? 0]),
    ),
  );
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState(null);

  const saveRoomPrice = async (event, room) => {
    event.preventDefault();
    setSavingId(room.id);
    setError("");
    try {
      await api(`/api/dashboard/accommodations/${property.id}/rooms/`, {
        method: "PATCH",
        body: { room_id: room.id, price: prices[room.id] },
      });
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSavingId(null);
    }
  };

  if (property.type === "House") {
    return (
      <section className="rental-pricing-editor">
        <div className="pricing-heading">
          <h3>Monthly rent</h3>
          <p>
            The house is rented as a whole. Set the monthly rent in the
            property details form. Payment is due before move-in.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="rental-pricing-editor">
      <div className="pricing-heading">
        <h3>Monthly room prices</h3>
        <p>
          Set the monthly rent on each room or unit. Payment is due once,
          before move-in.
        </p>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="pricing-list">
        {(property.room_list || []).map((room) => (
          <form
            className="pricing-row pricing-room-form"
            key={room.id}
            onSubmit={(event) => saveRoomPrice(event, room)}
          >
            <strong>{room.label}</strong>
            <label>
              Monthly price (PHP)
              <input
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                value={prices[room.id] ?? 0}
                onChange={(event) =>
                  setPrices((old) => ({
                    ...old,
                    [room.id]: event.target.value,
                  }))
                }
                required
              />
            </label>
            <button
              type="submit"
              className="btn btn-sand"
              disabled={savingId === room.id}
            >
              {savingId === room.id ? "Saving…" : "Save price"}
            </button>
          </form>
        ))}
        {!property.room_list?.length && (
          <p className="empty">Add a room or unit before setting a monthly price.</p>
        )}
      </div>
    </section>
  );
}
