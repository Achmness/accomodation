import StatusBadge from "../dashboard/StatusBadge.jsx";
import { dateOnly, money } from "./requestUtils.js";

// One rental extension request row.
export default function ExtensionRequestCard({
  extension,
  busy,
  readOnly,
  canDecide,
  onReview,
}) {
  return (
    <article className="req-card extension-card">
      <div className="req-card-main">
        <div className="req-card-title">
          <strong>{extension.seeker}</strong>
          <StatusBadge status={extension.status} />
        </div>
        <p className="req-card-property">
          {extension.accommodation}
          {extension.room ? (
            <>
              <span aria-hidden="true"> · </span>
              {extension.room}
            </>
          ) : null}
        </p>
        <dl className="req-facts">
          <div>
            <dt>Requested</dt>
            <dd>
              {extension.requested_months} month
              {extension.requested_months === 1 ? "" : "s"}
            </dd>
          </div>
          <div>
            <dt>Current end</dt>
            <dd>{dateOnly(extension.previous_rental_end)}</dd>
          </div>
          <div>
            <dt>New end</dt>
            <dd>{dateOnly(extension.requested_end)}</dd>
          </div>
          <div>
            <dt>Amount due</dt>
            <dd>{money(extension.amount_due)}</dd>
          </div>
        </dl>
        {extension.note && <p className="inquiry-message">{extension.note}</p>}
      </div>
      <div className="req-card-actions">
        {extension.status === "pending" && !readOnly && canDecide ? (
          <>
            <button
              type="button"
              className="btn btn-sand btn-sm"
              disabled={busy}
              onClick={() => onReview(extension, "approved")}
            >
              Approve
            </button>
            <button
              type="button"
              className="btn btn-line btn-sm"
              disabled={busy}
              onClick={() => onReview(extension, "declined")}
            >
              Decline
            </button>
          </>
        ) : (
          <span className="muted">
            {extension.status === "pending" ? "Awaiting review" : "Reviewed"}
          </span>
        )}
      </div>
    </article>
  );
}
