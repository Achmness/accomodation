import "./VerificationsPanel.css";
import { useMemo, useState } from "react";
import StatusBadge from "../../components/dashboard/StatusBadge.jsx";

const dateOnly = (value) => (value ? new Date(value).toLocaleDateString() : "—");

function ReviewActions({ item, kind, busy, onApprove, onReject }) {
  if (item.status !== "pending") return null;
  return (
    <div className="verification-actions">
      <button
        type="button"
        className="btn btn-accent btn-sm"
        disabled={busy}
        onClick={() => onApprove(item)}
      >
        {kind === "identity" ? "Approve" : "Approve owner"}
      </button>
      <button
        type="button"
        className="btn btn-line btn-sm"
        disabled={busy}
        onClick={() => onReject(item)}
      >
        Reject
      </button>
    </div>
  );
}

function Summary({ rows, label }) {
  return (
    <div className="verification-summary" aria-label={`${label} summary`}>
      {["pending", "approved", "rejected"].map((status) => (
        <div className={`verification-stat verification-stat--${status}`} key={status}>
          <span>{status[0].toUpperCase() + status.slice(1)}</span>
          <strong>{rows.filter((row) => (row.display_status || row.status) === status || (status === "pending" && (row.display_status || row.status) === "resubmitted")).length}</strong>
        </div>
      ))}
    </div>
  );
}

export default function Verifications({
  verifications = [],
  ownerApplications = [],
  busy = false,
  onReviewIdentity,
  onReviewOwnerApplication,
}) {
  const [category, setCategory] = useState("identity");
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [reviewDialog, setReviewDialog] = useState(null);
  const [reviewReason, setReviewReason] = useState("");
  const [reviewError, setReviewError] = useState("");
  const rows = category === "identity" ? verifications : ownerApplications;
  const label = category === "identity" ? "Seeker identity verification" : "Owner applications";
  const displayStatus = (item) => item.display_status || item.status;
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (status && displayStatus(row) !== status) return false;
      if (!needle) return true;
      return [row.name, row.email, row.property_name, row.property_address]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle));
    });
  }, [query, rows, status]);

  const openReview = (action, item) => {
    setReviewError("");
    setReviewReason("");
    setReviewDialog({ action, item, kind: category });
  };
  const confirmReview = async () => {
    if (!reviewDialog) return;
    if (reviewDialog.action === "reject" && !reviewReason.trim()) {
      setReviewError("A rejection reason is required.");
      return;
    }
    const callback = reviewDialog.kind === "identity"
      ? onReviewIdentity
      : onReviewOwnerApplication;
    const ok = await callback(
      reviewDialog.item.id,
      reviewDialog.action,
      reviewDialog.action === "reject" ? reviewReason.trim() : "",
    );
    if (ok !== false) setReviewDialog(null);
  };

  return (
    <section className="verifications-page" aria-label="Admin verification reviews">
      <header className="verifications-intro">
        <div>
          <span className="eyebrow">Admin governance</span>
          <h2 className="h-sm">Verification reviews</h2>
          <p className="muted">Review identity documents and ownership applications securely.</p>
        </div>
        <div className="verification-total">
          <strong>{verifications.length + ownerApplications.length}</strong>
          <span>records</span>
        </div>
      </header>

      <div className="verification-tabs" role="tablist" aria-label="Verification category">
        <button type="button" role="tab" aria-selected={category === "identity"} className={category === "identity" ? "is-active" : ""} onClick={() => { setCategory("identity"); setStatus(""); }}>
          Seeker identity <span>{verifications.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={category === "owners"} className={category === "owners" ? "is-active" : ""} onClick={() => { setCategory("owners"); setStatus(""); }}>
          Owner applications <span>{ownerApplications.length}</span>
        </button>
      </div>

      <Summary rows={rows} label={label} />

      <div className="verification-controls">
        <label>
          <span>Search</span>
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or email" />
        </label>
        <label>
          <span>Status</span>
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="resubmitted">Resubmitted</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </label>
      </div>

      <div className="verification-list">
        {!filtered.length ? (
          <div className="verification-empty">
            <strong>No {status || "submitted"} {category === "identity" ? "identity verifications" : "owner applications"}.</strong>
            <span>New submissions will appear here for Admin review.</span>
          </div>
        ) : (
          filtered.map((item) => (
            <article className="verification-card" key={`${category}-${item.id}`}>
              <div className="verification-card-main">
                <div className="verification-card-heading">
                  <div>
                    <h3>{item.name}</h3>
                    <p>{item.email}</p>
                  </div>
                  <StatusBadge
                    status={displayStatus(item)}
                    label={displayStatus(item) === "approved" ? "Approved" : displayStatus(item) === "resubmitted" ? "Resubmitted" : undefined}
                  />
                </div>
                {category === "identity" ? (
                  <dl className="verification-details">
                    <div><dt>ID type</dt><dd>{item.id_type_label}</dd></div>
                    <div><dt>Submitted</dt><dd>{dateOnly(item.submitted_at)}</dd></div>
                    <div><dt>Document</dt><dd>{item.original_filename || "Available privately"}</dd></div>
                  </dl>
                ) : (
                  <dl className="verification-details verification-details--owner">
                    <div><dt>Contact</dt><dd>{item.contact_number}</dd></div>
                    <div><dt>Property</dt><dd>{item.property_name} · {item.property_type || "Type not specified"}</dd></div>
                    <div><dt>Address</dt><dd>{item.property_address}</dd></div>
                    <div><dt>Proof</dt><dd>{item.proof_type_label}</dd></div>
                    <div><dt>Submitted</dt><dd>{dateOnly(item.submitted_at)}</dd></div>
                  </dl>
                )}
                {item.rejection_reason && <p className="verification-reason"><strong>Review reason:</strong> {item.rejection_reason}</p>}
                {item.reviewed_at && <p className="verification-review-meta">Reviewed {dateOnly(item.reviewed_at)}{item.reviewed_by ? ` by ${item.reviewed_by}` : ""}</p>}
              </div>
              <div className="verification-card-actions">
                {category === "identity" ? (
                  <>
                    {item.document_available && <a className="btn btn-line btn-sm" href={`/api/dashboard/verifications/${item.id}/document/`} target="_blank" rel="noreferrer">View front</a>}
                    {item.document_back_available && <a className="btn btn-line btn-sm" href={`/api/dashboard/verifications/${item.id}/document/?side=back`} target="_blank" rel="noreferrer">View back</a>}
                  </>
                ) : (
                  <>
                    {item.id_document_available && <a className="btn btn-line btn-sm" href={`/api/dashboard/owner-applications/${item.id}/documents/id/`} target="_blank" rel="noreferrer">View ID</a>}
                    {item.proof_document_available && <a className="btn btn-line btn-sm" href={`/api/dashboard/owner-applications/${item.id}/documents/proof/`} target="_blank" rel="noreferrer">View proof</a>}
                  </>
                )}
                <ReviewActions
                  item={item}
                  kind={category}
                  busy={busy}
                  onApprove={(item) => openReview("approve", item)}
                  onReject={(item) => openReview("reject", item)}
                />
              </div>
            </article>
          ))
        )}
      </div>

      {reviewDialog && (
        <div className="verification-modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setReviewDialog(null);
        }}>
          <section className="verification-modal" role="dialog" aria-modal="true" aria-labelledby="verification-modal-title">
            <h2 id="verification-modal-title">
              {reviewDialog.action === "reject" ? "Reject Verification" : "Approve Verification"}
            </h2>
            <p>
              {reviewDialog.action === "reject"
                ? "Please provide a reason for rejecting this submission. The applicant will be notified and can correct their documents before resubmitting."
                : `Confirm approving ${reviewDialog.item.name}'s ${reviewDialog.kind === "identity" ? "identity verification" : "Owner application"}.`}
            </p>
            {reviewDialog.action === "reject" && (
              <label className="verification-modal-field">
                <span>Rejection reason <em>(required)</em></span>
                <textarea
                  value={reviewReason}
                  onChange={(event) => { setReviewReason(event.target.value); setReviewError(""); }}
                  rows={4}
                  autoFocus
                  required
                />
              </label>
            )}
            {reviewError && <p className="verification-modal-error" role="alert">{reviewError}</p>}
            <div className="verification-modal-actions">
              <button type="button" className="btn btn-line btn-sm" onClick={() => setReviewDialog(null)} disabled={busy}>Cancel</button>
              <button type="button" className="btn btn-accent btn-sm" onClick={confirmReview} disabled={busy || (reviewDialog.action === "reject" && !reviewReason.trim())}>
                {busy ? "Saving…" : reviewDialog.action === "reject" ? "Confirm Rejection" : "Confirm Approval"}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
