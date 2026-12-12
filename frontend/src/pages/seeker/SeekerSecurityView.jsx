import { ViewHead } from "../../components/seeker/SeekerShared.jsx";

export default function SeekerSecurityView({
  currentUser,
  passwords,
  setPasswords,
  onChangePassword,
  busy,
}) {
  return (
    <section className="seeker-view">
      <ViewHead
        eyebrow="Account"
        title="Account security"
        subtitle="Keep your MinglaRent account protected."
      />
      <div className="seeker-security-grid">
        <form className="seeker-form" onSubmit={onChangePassword}>
          <h2>Change password</h2>
          <label className="field">
            <span>Current password</span>
            <input
              type="password"
              value={passwords.current_password}
              onChange={(event) =>
                setPasswords({ ...passwords, current_password: event.target.value })
              }
              autoComplete="current-password"
              required
            />
          </label>
          <label className="field">
            <span>New password</span>
            <input
              type="password"
              value={passwords.new_password}
              onChange={(event) =>
                setPasswords({ ...passwords, new_password: event.target.value })
              }
              autoComplete="new-password"
              minLength="8"
              required
            />
          </label>
          <label className="field">
            <span>Confirm new password</span>
            <input
              type="password"
              value={passwords.confirm_password}
              onChange={(event) =>
                setPasswords({ ...passwords, confirm_password: event.target.value })
              }
              autoComplete="new-password"
              minLength="8"
              required
            />
          </label>
          <div className="seeker-form-actions">
            <button className="btn btn-accent" disabled={busy}>
              {busy ? "Updating…" : "Update password"}
            </button>
          </div>
        </form>

        <aside className="seeker-security-status">
          <h2>Security status</h2>
          <ul>
            <li className="is-good">
              <span aria-hidden="true">✓</span> Password-protected account
            </li>
            <li className={currentUser.phone ? "is-good" : "is-warn"}>
              <span aria-hidden="true">{currentUser.phone ? "✓" : "!"}</span>
              {currentUser.phone ? "Phone number on file" : "Add a phone number"}
            </li>
            <li className={currentUser.avatar ? "is-good" : ""}>
              <span aria-hidden="true">{currentUser.avatar ? "✓" : "•"}</span>
              {currentUser.avatar ? "Profile photo added" : "Add a profile photo"}
            </li>
          </ul>
          <p>MinglaRent will never ask for your password by email or chat.</p>
        </aside>
      </div>
    </section>
  );
}
