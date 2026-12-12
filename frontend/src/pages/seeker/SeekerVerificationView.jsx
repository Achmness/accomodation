import Notice from "../../components/common/Notice.jsx";
import FileUpload from "../../components/common/FileUpload.jsx";
import StatusBadge from "../../components/dashboard/StatusBadge.jsx";
import {
  DOCUMENT_SIZE_ERROR,
  formatUploadSize,
  isImageWithinSizeLimit,
  MAX_IMAGE_SIZE_MB,
} from "../../utils/images.js";
import { ID_TYPE_OPTIONS, ViewHead, formatDay } from "../../components/seeker/SeekerShared.jsx";

export default function SeekerVerificationView({
  data,
  identityType,
  setIdentityType,
  identityFiles,
  setIdentityFiles,
  identityConsent,
  setIdentityConsent,
  identityError,
  setIdentityError,
  identityBusy,
  identityFormRef,
  onSubmitIdentity,
}) {
  return (
    <section className="seeker-view">
      <ViewHead
        eyebrow="Trust & safety"
        title="Identity verification"
        subtitle="Verify your identity once to unlock booking requests. Only MinglaRent Admins can review your document."
      />
      {(() => {
        const identity = data.identity_verification || {};
        const latest = identity.latest;
        const status = identity.status || "not_submitted";
        const canSubmit = identity.can_submit !== false && status !== "pending" && status !== "approved";
        return (
          <>
            <div className={`seeker-status-card is-${status}`}>
              <div>
                <span className="eyebrow">Current status</span>
                <h2>
                  {status === "approved"
                    ? "Verified"
                    : status === "pending"
                      ? "Pending Admin review"
                      : status === "rejected"
                        ? "Needs another submission"
                        : "Not submitted yet"}
                </h2>
                <p>
                  {status === "approved"
                    ? "Your identity is verified. You can submit booking requests."
                    : status === "pending"
                      ? "Your document is waiting for an Admin decision. You will be notified once it is reviewed."
                      : status === "rejected"
                        ? "Your previous submission was rejected. Review the reason below and submit a corrected document."
                        : "Submit a government-issued ID before requesting a booking."}
                </p>
                {status === "approved" && latest && (
                  <p className="seeker-status-meta">
                    Verified ID: <strong>{latest.id_type_label || "Government-issued ID"}</strong>
                    {latest.reviewed_at && <> · Verified {formatDay(latest.reviewed_at)}</>}
                  </p>
                )}
                {identity.rejection_reason && (
                  <p className="seeker-status-reason" role="alert">
                    <strong>Admin reason:</strong> {identity.rejection_reason}
                  </p>
                )}
              </div>
            </div>

            <div className="seeker-panel">
              <h2>Privacy notice and consent</h2>
              <p className="muted">
                Your ID is stored privately, accessible only to authorized Admins, and retained according to MinglaRent’s privacy policy.
              </p>
              <details className="seeker-privacy-details">
                <summary>View storage and retention details</summary>
                <p className="muted">Documents are never publicly served, every Admin view is access-logged, and records are purged after the applicable rejection or account-closure retention period.</p>
              </details>
            </div>

            {canSubmit && (
              <form ref={identityFormRef} className="seeker-form seeker-panel" onSubmit={onSubmitIdentity}>
                <div className="seeker-form-section-heading">
                  <span className="eyebrow">Step 1</span>
                  <h2>{status === "rejected" ? "Resubmit your ID" : "Submit your ID"}</h2>
                </div>
                <label className="field">
                  <span>Government-issued ID type</span>
                  <select
                    value={identityType}
                    onChange={(event) => setIdentityType(event.target.value)}
                    required
                  >
                    {ID_TYPE_OPTIONS.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="field">
                  <span>ID document (front and back)</span>
                  <div className="identity-document-uploads">
                    {[["front", "Front of ID"], ["back", "Back of ID"]].map(([side, label]) => (
                      <FileUpload
                        key={side}
                        id={`identity-document-${side}`}
                        label={`Upload ${side}`}
                        accept="image/png,image/jpeg,image/webp,application/pdf"
                        onChange={(event) => {
                          const file = event.target.files?.[0] || null;
                          if (file && !isImageWithinSizeLimit(file)) {
                            setIdentityFiles((current) => ({ ...current, [side]: null }));
                            event.target.value = "";
                            setIdentityError(DOCUMENT_SIZE_ERROR);
                            return;
                          }
                          setIdentityFiles((current) => ({ ...current, [side]: file }));
                          setIdentityError("");
                        }}
                        statusText={identityFiles[side] ? `${identityFiles[side].name} (${formatUploadSize(identityFiles[side])})` : "No file chosen"}
                        helper={`${label} · JPG, PNG, WEBP, or PDF · up to ${MAX_IMAGE_SIZE_MB} MB.`}
                        required
                      />
                    ))}
                  </div>
                </div>
                <label className="seeker-consent">
                  <input
                    type="checkbox"
                    checked={identityConsent}
                    onChange={(event) => setIdentityConsent(event.target.checked)}
                  />
                  <span>
                    I consent to MinglaRent collecting and reviewing my government-issued ID
                    for identity verification.
                  </span>
                </label>
                {identityError && <Notice error>{identityError}</Notice>}
                <div className="seeker-form-actions">
                  <button className="btn btn-accent" disabled={identityBusy}>
                    {identityBusy ? "Submitting…" : "Submit for verification"}
                  </button>
                </div>
              </form>
            )}

            {latest && (
              <div className="seeker-panel">
                <h2>Submission history</h2>
                <ul className="seeker-history">
                  {(identity.history || []).map((row) => (
                    <li key={row.id}>
                      <div>
                        <strong>{row.id_type_label || "Government-issued ID"}</strong>
                        <small>
                          Submitted {formatDay(row.submitted_at)}
                          {row.reviewed_by ? ` · Reviewed by ${row.reviewed_by}` : ""}
                        </small>
                        {row.rejection_reason && (
                          <small className="seeker-field-error">{row.rejection_reason}</small>
                        )}
                      </div>
                      <StatusBadge
                        status={row.status}
                        label={row.status === "approved" ? "Verified" : undefined}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        );
      })()}
    </section>
  );
}
