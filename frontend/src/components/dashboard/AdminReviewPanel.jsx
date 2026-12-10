import "./AdminReviewPanel.css";

const dateOnly = (value) => (value ? String(value).slice(0, 10) : "—");

function ReviewActions({ onApprove, onReject, approveLabel = "Approve", approveDisabled = false }) {
  return (
    <div className="admin-review-actions">
      <button type="button" className="btn btn-accent btn-sm" onClick={onApprove} disabled={approveDisabled}>
        {approveLabel}
      </button>
      <button type="button" className="btn btn-line btn-sm" onClick={onReject}>
        Reject
      </button>
    </div>
  );
}

function rejectionReason(label) {
  const value = window.prompt(label);
  return value == null ? null : value.trim();
}

export default function AdminReviewPanel({
  verifications = [],
  ownerApplications = [],
  propertyRequests = { removals: [], reactivations: [] },
  onReviewIdentity,
  onReviewOwnerApplication,
  onReviewPropertyRequest,
}) {
  const pendingVerifications = verifications.filter((item) => item.status === "pending");
  const pendingOwners = ownerApplications.filter((item) => item.status === "pending");
  const pendingRemovals = (propertyRequests.removals || []).filter((item) => item.status === "pending");
  const pendingReactivations = (propertyRequests.reactivations || []).filter((item) => item.status === "pending");
  const hasReviews = pendingVerifications.length || pendingOwners.length || pendingRemovals.length || pendingReactivations.length;

  const reject = (label, callback, id) => {
    const reason = rejectionReason(label);
    if (reason == null || !reason) return;
    callback(id, "reject", reason);
  };

  return (
    <section className="admin-review-panel" aria-label="Admin review queues">
      <header className="admin-review-header">
        <div>
          <span className="eyebrow">Governance queues</span>
          <h2 className="h-sm">Reviews requiring attention</h2>
          <p className="muted">Identity, ownership, and listing decisions stay separate.</p>
        </div>
      </header>

      {!hasReviews && <p className="admin-review-empty">No pending reviews right now.</p>}

      {pendingVerifications.length > 0 && (
        <div className="admin-review-section">
          <div className="admin-review-section-title">
            <strong>Seeker identity verification</strong>
            <span>{pendingVerifications.length}</span>
          </div>
          {pendingVerifications.map((item) => (
            <article className="admin-review-row" key={`identity-${item.id}`}>
              <div className="admin-review-copy">
                <strong>{item.name}</strong>
                <small>{item.email} · {item.id_type_label}</small>
                <small>Submitted {dateOnly(item.submitted_at)}</small>
              </div>
              <div className="admin-review-row-actions">
                {item.document_available && (
                  <a className="btn btn-line btn-sm" href={`/api/dashboard/verifications/${item.id}/document/`} target="_blank" rel="noreferrer">
                    View ID
                  </a>
                )}
                <ReviewActions
                  onApprove={() => onReviewIdentity(item.id, "approve")}
                  onReject={() => reject("Reason for rejecting this identity verification:", onReviewIdentity, item.id)}
                  approveLabel="Verify"
                />
              </div>
            </article>
          ))}
        </div>
      )}

      {pendingOwners.length > 0 && (
        <div className="admin-review-section">
          <div className="admin-review-section-title">
            <strong>Property Owner applications</strong>
            <span>{pendingOwners.length}</span>
          </div>
          {pendingOwners.map((item) => (
            <article className="admin-review-row" key={`owner-${item.id}`}>
              <div className="admin-review-copy">
                <strong>{item.name}</strong>
                <small>{item.email} · {item.property_name}</small>
                <small>{item.property_address} · Submitted {dateOnly(item.submitted_at)}</small>
              </div>
              <div className="admin-review-row-actions">
                {item.id_document_available && (
                  <a className="btn btn-line btn-sm" href={`/api/dashboard/owner-applications/${item.id}/documents/id/`} target="_blank" rel="noreferrer">
                    View ID
                  </a>
                )}
                {item.proof_document_available && (
                  <a className="btn btn-line btn-sm" href={`/api/dashboard/owner-applications/${item.id}/documents/proof/`} target="_blank" rel="noreferrer">
                    View proof
                  </a>
                )}
                <ReviewActions
                  onApprove={() => onReviewOwnerApplication(item.id, "approve")}
                  onReject={() => reject("Reason for rejecting this Owner application:", onReviewOwnerApplication, item.id)}
                  approveLabel="Approve Owner"
                />
              </div>
            </article>
          ))}
        </div>
      )}

      {(pendingRemovals.length > 0 || pendingReactivations.length > 0) && (
        <div className="admin-review-section">
          <div className="admin-review-section-title">
            <strong>Property listing requests</strong>
            <span>{pendingRemovals.length + pendingReactivations.length}</span>
          </div>
          {[...pendingRemovals, ...pendingReactivations].map((item) => {
            const removal = item.kind === "removal";
            const blockers = item.eligibility?.blockers || [];
            return (
              <article className="admin-review-row" key={`${item.kind}-${item.id}`}>
                <div className="admin-review-copy">
                  <strong>{removal ? "Removal" : "Reactivation"}: {item.property}</strong>
                  <small>Owner: {item.owner} · Submitted {dateOnly(item.submitted_at)}</small>
                  <small>{removal ? item.reason_label : (item.note || "Owner requested reactivation.")}</small>
                  {removal && blockers.length > 0 && (
                    <small className="admin-review-warning">Cannot approve yet: {blockers.join("; ")}</small>
                  )}
                </div>
                <ReviewActions
                  onApprove={() => onReviewPropertyRequest(item.kind, item.id, "approve")}
                  onReject={() => reject(`Reason for rejecting this ${removal ? "removal" : "reactivation"} request:`, (id, action, reason) => onReviewPropertyRequest(item.kind, id, action, reason), item.id)}
                  approveLabel="Approve"
                  approveDisabled={removal && blockers.length > 0}
                />
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
