import Notice from "../../components/common/Notice.jsx";
import FileUpload from "../../components/common/FileUpload.jsx";
import { MAX_IMAGE_SIZE_MB } from "../../utils/images.js";
import { Avatar, ViewHead } from "../../components/seeker/SeekerShared.jsx";

export default function SeekerProfileView({
  currentUser,
  previewUser,
  profile,
  setProfile,
  phoneError,
  setPhoneError,
  emailChangeEmail,
  setEmailChangeEmail,
  emailChangeBusy,
  emailChangeMessage,
  emailChangeError,
  onRequestEmailChange,
  avatarFile,
  avatarPreview,
  avatarError,
  onPickAvatar,
  onClearAvatar,
  removeAvatar,
  fileInputRef,
  profileNotice,
  onSaveProfile,
  busy,
}) {
  return (
    <section className="seeker-view">
      <ViewHead
        eyebrow="Account"
        title="Personal info"
        subtitle="Update the details linked to your MinglaRent account."
      />
      <Notice>{profileNotice}</Notice>
      <form className="seeker-form" onSubmit={onSaveProfile}>
        <div className="seeker-profile-preview">
          <Avatar user={previewUser} large />
          <div>
            <strong>Profile photo</strong>
            <small>PNG, JPG, WEBP, or GIF. Up to {MAX_IMAGE_SIZE_MB} MB.</small>
            {avatarError && (
              <small className="seeker-field-error" role="alert">
                {avatarError}
              </small>
            )}
            <div className="seeker-avatar-actions">
              <FileUpload
                id="profile-photo-upload"
                inputRef={fileInputRef}
                label={(currentUser.avatar || avatarPreview) && !removeAvatar ? "Change photo" : "Upload photo"}
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={onPickAvatar}
                statusText={avatarFile ? avatarFile.name : (currentUser.avatar && !removeAvatar ? "Current photo" : "No photo selected")}
              />
              {(currentUser.avatar || avatarPreview) && !removeAvatar && (
                <button type="button" className="seeker-remove-photo" onClick={onClearAvatar}>
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>
        <label className="field">
          <span>Full name</span>
          <input
            value={profile.name}
            onChange={(event) => setProfile({ ...profile, name: event.target.value })}
            autoComplete="name"
            maxLength="80"
            required
          />
        </label>
        <label className="field">
          <span>Email</span>
          <input
            type="email"
            value={profile.email}
            readOnly
            autoComplete="email"
            aria-describedby="seeker-current-email-help"
          />
          <small className="seeker-field-help" id="seeker-current-email-help">
            This is your sign-in email. It only changes after verification.
          </small>
        </label>
        <div className="seeker-email-change">
          <label className="field" htmlFor="seeker-new-email">
            <span>Change email address</span>
            <input
              id="seeker-new-email"
              type="email"
              value={emailChangeEmail}
              onChange={(event) => setEmailChangeEmail(event.target.value)}
              autoComplete="email"
              placeholder="you@example.com"
            />
          </label>
          <button
            type="button"
            className="btn btn-line btn-sm"
            onClick={onRequestEmailChange}
            disabled={emailChangeBusy || !emailChangeEmail.trim()}
          >
            {emailChangeBusy ? "Sending…" : "Send verification link"}
          </button>
          {emailChangeError && <small className="seeker-field-error" role="alert">{emailChangeError}</small>}
          {emailChangeMessage && <small className="seeker-field-success" role="status">{emailChangeMessage}</small>}
        </div>
        <label className="field">
          <span>Phone number</span>
          <input
            type="tel"
            value={profile.phone}
            onChange={(event) => {
              setProfile({ ...profile, phone: event.target.value });
              setPhoneError("");
            }}
            autoComplete="tel"
            inputMode="tel"
            maxLength="13"
            placeholder="09XXXXXXXXX or +639XXXXXXXXX"
            aria-invalid={Boolean(phoneError)}
            aria-describedby={phoneError ? "seeker-phone-error" : "seeker-phone-help"}
          />
          {phoneError ? (
            <small className="seeker-field-error" id="seeker-phone-error" role="alert">
              {phoneError}
            </small>
          ) : (
            <small className="seeker-field-help" id="seeker-phone-help">
              Philippine mobile number only. It will be saved in +639 format.
            </small>
          )}
        </label>
        <div className="seeker-form-actions">
          <button className="btn btn-accent" disabled={busy}>
            {busy ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>
    </section>
  );
}
