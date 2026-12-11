import "./RoomComparisonModal.css";
import { useEffect, useRef, useState } from "react";
import { api } from "../../services/api.js";
import { formatPrice } from "../../utils/app.js";

const NOT_LISTED = "Not listed";

function splitLines(value) {
  return String(value || "")
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function roomLabel(room) {
  const label = String(room?.label || "").trim();
  if (!label) return `Room ${room?.id ?? ""}`.trim();
  return /^\d+$/.test(label) ? `Room ${label}` : label;
}

function roomAvailability(room, property) {
  if (property.status !== "active") return "Property unavailable";
  if (room.status === "maintenance") return "Under maintenance";
  if (room.status === "available") return "Available";
  return "Occupied";
}

function monthlyRate(value, rateUnit) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0
    ? `${formatPrice(amount)} / ${rateUnit}`
    : NOT_LISTED;
}

function propertyRows(property) {
  const rooms = property.room_list || [];
  const prices = rooms
    .map((room) => Number(room.price))
    .filter((price) => Number.isFinite(price) && price > 0);
  const startingPrice = prices.length
    ? Math.min(...prices)
    : Number(property.price);
  const rateUnit = property.type === "Dormitory" ? "person / month" : "month";
  const types = rooms.length
    ? [...new Set(rooms.map(roomLabel))]
    : property.room_types?.length
      ? property.room_types
      : property.type === "House"
        ? ["Entire house"]
        : [];
  const roomPrices = rooms.length
    ? rooms.map((room) => `${roomLabel(room)}: ${monthlyRate(room.price, rateUnit)}`)
    : [`${property.type === "House" ? "Entire house" : property.type}: ${monthlyRate(property.price, rateUnit)}`];
  const availability = property.type === "House"
    ? property.available > 0
      ? ["Entire house available"]
      : ["Entire house unavailable"]
    : [
        `${property.available ?? 0} of ${property.rooms ?? rooms.length} rooms available`,
        ...rooms.map((room) => `${roomLabel(room)}: ${roomAvailability(room, property)}`),
      ];

  return [
    { label: "Starting monthly price", value: monthlyRate(startingPrice, rateUnit) },
    { label: "Room monthly prices", value: roomPrices },
    { label: "Room types", value: types },
    { label: "Room availability", value: availability },
    { label: "Barangay", value: property.barangay || property.address || NOT_LISTED },
    { label: "Key amenities", value: splitLines(property.facilities).slice(0, 5) },
  ];
}

function roomRows(property) {
  const rateUnit = property.type === "Dormitory" ? "person / month" : "month";
  return [
    {
      label: "Room name / type",
      value: (room) => `${roomLabel(room)} · ${property.type}`,
    },
    {
      label: "Monthly rate",
      value: (room) => monthlyRate(room.price, rateUnit),
    },
    {
      label: "Capacity / available slots",
      value: (room) => {
        const capacity = Number(room.max_occupants);
        const slots = property.status !== "active"
          ? 0
          : Number(
              room.slots_remaining ?? Math.max(0, capacity - Number(room.occupied_slots || 0)),
            );
        return `${capacity} ${capacity === 1 ? "occupant" : "occupants"} · ${slots} ${slots === 1 ? "slot" : "slots"} available`;
      },
    },
    { label: "Status", value: (room) => roomAvailability(room, property) },
    {
      label: "Room details",
      value: (room) => {
        const details = [];
        if (room.description?.trim()) details.push(room.description.trim());
        if (Number(room.bedrooms) > 0) details.push(`${room.bedrooms} bedrooms`);
        if (Number(room.bathrooms) > 0) details.push(`${room.bathrooms} bathrooms`);
        return details.length ? details : [NOT_LISTED];
      },
    },
    {
      label: "Amenities",
      value: () => splitLines(property.facilities).slice(0, 5),
    },
  ];
}

function CellValue({ value }) {
  if (Array.isArray(value)) {
    return value.length ? (
      <ul className="room-compare-list">
        {value.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}
      </ul>
    ) : (
      <span className="room-compare-missing">{NOT_LISTED}</span>
    );
  }
  return value || <span className="room-compare-missing">{NOT_LISTED}</span>;
}

export default function RoomComparisonModal({
  properties: selectedProperties = null,
  property = null,
  onClose,
}) {
  const [loadedProperties, setLoadedProperties] = useState([]);
  const [loading, setLoading] = useState(Boolean(selectedProperties));
  const [error, setError] = useState("");
  const closeRef = useRef(null);
  const isRoomComparison = Boolean(property);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previouslyFocused = document.activeElement;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, []);

  useEffect(() => {
    if (!selectedProperties) return undefined;
    let cancelled = false;
    setLoading(true);
    setError("");
    Promise.all(
      selectedProperties.map(async (selected) => {
        if (Array.isArray(selected.room_list)) return selected;
        const response = await api(`/api/properties/${selected.propertyId ?? selected.id}/`);
        return response.property;
      }),
    )
      .then((results) => {
        if (!cancelled) setLoadedProperties(results);
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedProperties]);

  const comparedProperties = isRoomComparison
    ? [property]
    : loadedProperties;
  const columns = isRoomComparison
    ? property.room_list || []
    : comparedProperties;
  const rows = isRoomComparison
    ? roomRows(property).map((row) => ({
        label: row.label,
        values: columns.map((room) => row.value(room)),
      }))
    : comparedProperties.length
      ? propertyRows(comparedProperties[0]).map((row, rowIndex) => ({
          label: row.label,
          values: comparedProperties.map((item) => propertyRows(item)[rowIndex].value),
        }))
      : [];

  if (isRoomComparison && columns.length < 2) return null;

  return (
    <div
      className="room-compare-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="room-compare-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="room-compare-title"
      >
        <header className="room-compare-header">
          <div>
            <span className="room-compare-eyebrow">
              {isRoomComparison ? "Room information" : "MinglaRent comparison"}
            </span>
            <h2 id="room-compare-title">
              {isRoomComparison ? `Compare rooms at ${property.name}` : "Compare properties"}
            </h2>
          </div>
          <button
            ref={closeRef}
            className="room-compare-close"
            type="button"
            onClick={onClose}
            aria-label="Close comparison"
          >
            ×
          </button>
        </header>
        {loading ? (
          <p className="room-compare-state" role="status">Loading comparison…</p>
        ) : error ? (
          <p className="room-compare-state room-compare-error" role="alert">{error}</p>
        ) : (
          <div className="room-compare-table-wrap">
            <table className="room-compare-table">
              <thead>
                <tr>
                  <th scope="col">Compare</th>
                  {columns.map((item, index) => (
                    <th scope="col" key={isRoomComparison ? item.id : item.id ?? item.propertyId ?? index}>
                      <div className="room-compare-property">
                        {item.image && (
                          <img src={item.image} alt="" />
                        )}
                        <strong>
                          {isRoomComparison
                            ? roomLabel(item)
                            : item.name || selectedProperties?.[index]?.propertyName || "Property"}
                        </strong>
                        <span>{isRoomComparison ? property.type : item.type}</span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    {row.values.map((value, index) => (
                      <td key={`${row.label}-${index}`}>
                        <CellValue value={value} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
