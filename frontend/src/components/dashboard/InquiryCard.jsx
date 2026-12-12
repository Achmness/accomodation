import StatusBadge from "../dashboard/StatusBadge.jsx";
import { dateOnly } from "./requestUtils.js";

// One general inquiry row.
export default function InquiryCard({ item, busy, readOnly, onMarkAnswered }) {
  return (
    <article className="req-card inquiry-card">
      <div className="req-card-main">
        <div className="req-card-title">
          <strong>{item.name}</strong>
          <StatusBadge status={item.status} />
        </div>
        <p className="req-card-property">
          {item.accommodation}
          <span aria-hidden="true"> · </span>
          {item.email}
        </p>
        <p className="inquiry-message">{item.message}</p>
        <small className="muted">Received {dateOnly(item.created_at)}</small>
      </div>
      <div className="req-card-actions">
        <a
          className="btn btn-line btn-sm"
          href={`mailto:${item.email}?subject=${encodeURIComponent(
            `Reply to your inquiry about ${item.accommodation}`,
          )}`}
        >
          Reply by email
        </a>
        {item.status === "new" && !readOnly && (
          <button
            type="button"
            className="btn btn-sand btn-sm"
            disabled={busy}
            onClick={() => onMarkAnswered(item)}
          >
            Mark answered
          </button>
        )}
      </div>
    </article>
  );
}
