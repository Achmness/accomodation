import "./AuthLayout.css";
import { Link, useNavigate } from "react-router-dom";
import { useState } from "react";
import { api } from "../services/api.js";
import Notice from "../components/common/Notice.jsx";
import LogoMark from "../components/layout/LogoMark.jsx";
import { EMAIL_FORMAT_ERROR, emailValidationError, GMAIL_DOMAIN_ERROR, MIN_PASSWORD_LENGTH, normalizeEmail } from "../utils/validation.js";

export default function RegisterPage({ onAuthenticated }) {
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [password, setPassword] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    values.email = normalizeEmail(values.email);
    const emailIssue = emailValidationError(values.email);
    setEmailError(emailIssue); setError("");
    if (emailIssue) return;
    setBusy(true);
    try {
      const result = await api("/api/auth/register/", { method: "POST", body: values });
      if (result.requires_email_verification) { navigate(`/verify-email/?pending=1&email=${encodeURIComponent(values.email)}`); return; }
      onAuthenticated(result.user); navigate("/");
    } catch (requestError) {
      const requestMessage = requestError.message || "Could not create the account.";
      if (/gmail|email domain/i.test(requestMessage)) setEmailError(GMAIL_DOMAIN_ERROR);
      else if (/valid email/i.test(requestMessage)) setEmailError(EMAIL_FORMAT_ERROR);
      else setError(requestMessage);
    } finally { setBusy(false); }
  };

  return (
    <main className="auth-page">
      <aside className="auth-side"><Link to="/" className="logo"><LogoMark /><span>MinglaRent</span></Link><div><h2>Find your place.<br />Book with confidence.</h2><p>Create a Seeker account to book a stay. You can apply to become a Property Owner anytime from your dashboard.</p></div></aside>
      <section className="auth-main"><div className="auth-card">
        <Notice error>{error}</Notice><h1>Create your account</h1><p className="sub">It takes less than a minute.</p>
        <form className="auth-form" onSubmit={submit}>
          <div className="field"><label htmlFor="name">Full name</label><input id="name" name="name" autoComplete="name" required maxLength="80" /></div>
          <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" value={email} onChange={(event) => { setEmail(event.target.value); if (emailError) setEmailError(""); }} aria-invalid={Boolean(emailError)} aria-describedby={emailError ? "register-email-error" : undefined} required />{emailError && <span className="field-error" id="register-email-error" role="alert">{emailError}</span>}</div>
          <div className="field"><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={MIN_PASSWORD_LENGTH} required /></div>
          <div className="field"><label htmlFor="confirm">Confirm password</label><input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required /></div>
          <button className="btn btn-accent" disabled={busy}>{busy ? "Please wait…" : "Create account"}</button>
        </form>
        <p className="switch">Already registered? <Link to="/login">Log in</Link></p>
      </div></section>
    </main>
  );
}
