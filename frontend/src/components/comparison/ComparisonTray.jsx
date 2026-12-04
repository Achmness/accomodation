import "./ComparisonTray.css";
import { Link, useLocation } from "react-router-dom";
import useComparison from "../../hooks/useComparison.js";

export default function ComparisonTray() {
  const { pathname } = useLocation();
  const { units, remove, clear, count, limit } = useComparison();

  const hidden =
    pathname === "/compare" ||
    pathname === "/compare/" ||
    pathname === "/login" ||
    pathname === "/register" ||
    pathname.startsWith("/email-change/confirm");

  if (hidden || !count) return null;

  return (
    <aside className="compare-tray" aria-label="Room comparison selection">
      <div className="compare-tray-summary">
        <strong>
          {count} of {limit} rooms selected
        </strong>
        <span>Compare rooms from the same or different properties.</span>
      </div>
      <ul className="compare-tray-chips" aria-label="Selected rooms">
        {units.map((unit) => (
          <li key={unit.key}>
            <span>
              <strong>{unit.roomLabel || "Room"}</strong>
              <small>{unit.propertyName || "Property"}</small>
            </span>
            <button
              type="button"
              onClick={() => remove(unit.key)}
              aria-label={`Remove ${unit.roomLabel || "room"} from comparison`}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <div className="compare-tray-actions">
        <button type="button" className="btn btn-line btn-sm" onClick={clear}>
          Clear
        </button>
        {count >= 2 ? (
          <Link className="btn btn-accent btn-sm" to="/compare">
            Compare selected ({count})
          </Link>
        ) : (
          <span className="compare-tray-hint">Select one more room</span>
        )}
      </div>
    </aside>
  );
}
