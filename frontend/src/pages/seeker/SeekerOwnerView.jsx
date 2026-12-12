import Notice from "../../components/common/Notice.jsx";
import FileUpload from "../../components/common/FileUpload.jsx";
import StatusBadge from "../../components/dashboard/StatusBadge.jsx";
import {
  DOCUMENT_SIZE_ERROR,
  formatUploadSize,
  isImageWithinSizeLimit,
  MAX_IMAGE_SIZE_MB,
} from "../../utils/images.js";
import {
  ACCOMMODATION_TYPE_OPTIONS,
  ID_TYPE_OPTIONS,
  ViewHead,
  formatDay,
} from "../../components/seeker/SeekerShared.jsx";

export default function SeekerOwnerView({
  data,
  ownerForm,
  setOwnerForm,
  preferenceOptions,
  ownerProofFile,
  setOwnerProofFile,
  ownerIdType,
  setOwnerIdType,
  ownerIdFile,
  setOwnerIdFile,
  ownerIdBackFile,
  setOwnerIdBackFile,
  ownerError,
  setOwnerError,
  ownerBusy,
  ownerFormRef,
  onSubmitOwnerApplication,
}) {
  return (
    <section className="seeker-view">
      <ViewHead
        eyebrow="Grow with MinglaRent"
        title="Become a Property Owner"
        subtitle="Apply to list your property. Once approved, this same account becomes your Owner Dashboard — your email, password, profile, bookings, and payments stay intact."
      />
      {(() => {
        const application = data.owner_application || {};
        const status = application.status || "not_applied";
        const latest = application.latest;
        const canSubmit = status !== "pending" && status !== "approved";
        return (
          <>
            <div className={`seeker-status-card is-${status}`}>
              <div>
                <span className="eyebrow">Application status</span>
                <h2>
                  {status === "pending"
                    ? "Pending Admin review"
                    : status === "rejected"
                      ? "Not approved yet"
                      : status === "approved"
                        ? "Approved"
                        : "Not applied yet"}
                </h2>
                <p>
                  {status === "pending"
                    ? "An Admin is reviewing your application. You will be notified once a decision is made."
                    : status === "rejected"
                      ? "Your application was rejected. Review the reason below, fix the details, and reapply."
                      : status === "approved"
                        ? "Your account is already an Owner account."
                        : "Submit your details, proof of ownership or authorization, and an ID."}
                </p>
                {application.rejection_reason && (
                  <p className="seeker-status-reason" role="alert">
                    <strong>Admin reason:</strong> {application.rejection_reason}
                  </p>
                )}
              </div>
            </div>

            <div className="seeker-panel">
              <h2>Identity check</h2>
              <p className="muted">
                {application.identity_verified
                  ? "Your verified ID from Identity Verification will be reused for this application."
                  : "Upload a government-issued ID with this application, or complete Identity Verification first."}
              </p>
            </div>

            {canSubmit && (
              <form ref={ownerFormRef} className="seeker-form seeker-panel" onSubmit={onSubmitOwnerApplication}>
                <div className="seeker-form-section-heading">
                  <span className="eyebrow">Application details</span>
                  <h2>{status === "rejected" ? "Reapply as an owner" : "Owner application"}</h2>
                </div>
                <h3 className="seeker-form-section-title">1. Applicant information</h3>
                <div className="seeker-form-grid">
                  <label className="field">
                    <span>Full legal name</span>
                    <input
                      value={ownerForm.full_name}
                      onChange={(event) =>
                        setOwnerForm({ ...ownerForm, full_name: event.target.value })
                      }
                      maxLength="80"
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Contact number</span>
                    <input
                      value={ownerForm.contact_number}
                      onChange={(event) =>
                        setOwnerForm({ ...ownerForm, contact_number: event.target.value })
                      }
                      maxLength="32"
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Property name</span>
                    <input
                      value={ownerForm.property_name}
                      onChange={(event) =>
                        setOwnerForm({ ...ownerForm, property_name: event.target.value })
                      }
                      maxLength="120"
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Property type</span>
                    <select
                      value={ownerForm.property_type}
                      onChange={(event) =>
                        setOwnerForm({ ...ownerForm, property_type: event.target.value })
                      }
                    >
                      {ACCOMMODATION_TYPE_OPTIONS.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <h3 className="seeker-form-section-title">2. Property information</h3>
                <label className="field">
                  <span>Property address</span>
                  <input
                    value={ownerForm.property_address}
                    onChange={(event) =>
                      setOwnerForm({ ...ownerForm, property_address: event.target.value })
                    }
                    maxLength="240"
                    required
                  />
                </label>
                <div className="seeker-form-grid owner-location-grid">
                  <label className="field">
                    <span>Barangay</span>
                    <select
                      value={ownerForm.barangay}
                      onChange={(event) =>
                        setOwnerForm({ ...ownerForm, barangay: event.target.value })
                      }
                      required
                    >
                      <option value="" disabled>Select barangay...</option>
                      {preferenceOptions.barangays.map((barangay) => (
                        <option key={barangay} value={barangay}>{barangay}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>City</span>
                    <input value="Minglanilla" readOnly aria-describedby="owner-city-help" />
                    <small id="owner-city-help" className="owner-city-help">
                      MinglaRent currently serves Minglanilla, Cebu only.
                    </small>
                  </label>
                </div>
                <h3 className="seeker-form-section-title">3. Proof of ownership or authorization</h3>
                <label className="field">
                  <span>Proof type</span>
                  <select
                    value={ownerForm.proof_type}
                    onChange={(event) =>
                      setOwnerForm({ ...ownerForm, proof_type: event.target.value })
                    }
                  >
                    <option value="ownership">Proof of property ownership</option>
                    <option value="authorization">Authorization to rent or manage</option>
                  </select>
                </label>
                <label className="field">
                  <span>Upload proof</span>
                  <FileUpload
                    id="owner-proof-upload"
                    label="Upload proof"
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    onChange={(event) => {
                      const file = event.target.files?.[0] || null;
                      if (file && !isImageWithinSizeLimit(file)) {
                        setOwnerProofFile(null);
                        event.target.value = "";
                        setOwnerError(DOCUMENT_SIZE_ERROR);
                        return;
                      }
                      setOwnerProofFile(file);
                      setOwnerError("");
                    }}
                    statusText={ownerProofFile ? `${ownerProofFile.name} (${formatUploadSize(ownerProofFile)})` : "No file chosen"}
                    helper={`JPG, PNG, WEBP, or PDF · up to ${MAX_IMAGE_SIZE_MB} MB.`}
                    required
                  />
                </label>
                {!application.identity_verified && (
                  <>
                    <h3 className="seeker-form-section-title">4. Identity verification</h3>
                    <label className="field">
                      <span>Government-issued ID type</span>
                      <select
                        value={ownerIdType}
                        onChange={(event) => setOwnerIdType(event.target.value)}
                      >
                        {ID_TYPE_OPTIONS.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>Government-issued ID front</span>
                      <FileUpload
                        id="owner-id-upload"
                        label="Upload front"
                        accept="image/png,image/jpeg,image/webp,application/pdf"
                        onChange={(event) => {
                          const file = event.target.files?.[0] || null;
                          if (file && !isImageWithinSizeLimit(file)) {
                            setOwnerIdFile(null);
                            event.target.value = "";
                            setOwnerError(DOCUMENT_SIZE_ERROR);
                            return;
                          }
                          setOwnerIdFile(file);
                          setOwnerError("");
                        }}
                        statusText={ownerIdFile ? `${ownerIdFile.name} (${formatUploadSize(ownerIdFile)})` : "No file chosen"}
                        helper={`JPG, PNG, WEBP, or PDF · up to ${MAX_IMAGE_SIZE_MB} MB.`}
                        required
                      />
                    </label>
                    <label className="field">
                      <span>Government-issued ID back</span>
                      <FileUpload
                        id="owner-id-back-upload"
                        label="Upload back"
                        accept="image/png,image/jpeg,image/webp,application/pdf"
                        onChange={(event) => {
                          const file = event.target.files?.[0] || null;
                          if (file && !isImageWithinSizeLimit(file)) {
                            setOwnerIdBackFile(null);
                            event.target.value = "";
                            setOwnerError(DOCUMENT_SIZE_ERROR);
                            return;
                          }
                          setOwnerIdBackFile(file);
                          setOwnerError("");
                        }}
                        statusText={ownerIdBackFile ? `${ownerIdBackFile.name} (${formatUploadSize(ownerIdBackFile)})` : "No file chosen"}
                        helper={`JPG, PNG, WEBP, or PDF · up to ${MAX_IMAGE_SIZE_MB} MB.`}
                        required
                      />
                    </label>
                  </>
                )}
                <label className="field">
                  <span>Note to the review team (optional)</span>
                  <textarea
                    rows={3}
                    maxLength="1000"
                    value={ownerForm.note}
                    onChange={(event) =>
                      setOwnerForm({ ...ownerForm, note: event.target.value })
                    }
                  />
                </label>
                {ownerError && <Notice error>{ownerError}</Notice>}
                <div className="seeker-form-actions">
                  <button className="btn btn-accent" disabled={ownerBusy}>
                    {ownerBusy ? "Submitting…" : "Submit application"}
                  </button>
                </div>
              </form>
            )}

            {latest && (
              <div className="seeker-panel">
                <h2>Application history</h2>
                <ul className="seeker-history">
                  {(application.history || []).map((row) => (
                    <li key={row.id}>
                      <div>
                        <strong>{row.property_name}</strong>
                        <small>
                          {row.proof_type_label || "Proof"} · Submitted {formatDay(row.submitted_at)}
                          {row.reviewed_by ? ` · Reviewed by ${row.reviewed_by}` : ""}
                        </small>
                        {row.rejection_reason && (
                          <small className="seeker-field-error">{row.rejection_reason}</small>
                        )}
                      </div>
                      <StatusBadge status={row.status} />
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
