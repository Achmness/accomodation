import "./CompareToggle.css";
import useComparison from "../../hooks/useComparison.js";
import { comparisonKey } from "../../utils/comparison.js";

function roomDisplayLabel(room) {
  const label = String(room?.label || "").trim();
  if (!label) return room ? `Room ${room.id}` : "Entire house";
  return /^\d+$/.test(label) ? `Room ${label}` : label;
}

export default function CompareToggle({
  property,
  room = null,
  disabled = false,
  className = "",
}) {
  const { units, add, remove, limit } = useComparison();
  if (!property?.id) return null;

  const roomId = room?.id ?? null;
  const key = comparisonKey(property.id, roomId);
  const selected = units.some((unit) => unit.key === key);
  const limitReached = units.length >= limit && !selected;
  const unavailable = disabled || (!room && property.status !== "active");
  const isDisabled = !selected && (unavailable || limitReached);
  const unitLabel = roomDisplayLabel(room);
  const title = selected
    ? `Remove ${unitLabel} from comparison`
    : unavailable
      ? `${unitLabel} is not available for comparison`
      : limitReached
        ? "Remove a selected room before adding another (maximum 4)."
        : `Compare ${unitLabel}`;

  const toggle = () => {
    if (selected) {
      remove(key);
      return;
    }
    add({
      propertyId: property.id,
      roomId,
      propertyName: property.name,
      roomLabel: unitLabel,
      propertyType: property.type,
      price: room ? room.price : property.price,
    });
  };

  return (
    <button
      type="button"
      className={`btn btn-line btn-sm compare-toggle${selected ? " is-selected" : ""}${className ? ` ${className}` : ""}`}
      onClick={toggle}
      disabled={isDisabled}
      aria-pressed={selected}
      aria-label={title}
      title={title}
    >
      {selected ? "✓ Comparing" : "Compare"}
    </button>
  );
}
