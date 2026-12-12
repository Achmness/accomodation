import "./AuthLayout.css";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useState } from "react";
import { api, refreshCsrf } from "../services/api.js";
import Notice from "../components/common/Notice.jsx";
import LogoMark from "../components/layout/LogoMark.jsx";
import { staffRole } from "../utils/app.js";
import { MIN_PASSWORD_LENGTH, normalizeEmail } from "../utils/validation.js";

export default function LoginPage({ onAuthenticated }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [resendBusy, setResendBusy] = useState(false);
  const [resendMessage, setResendMessage] = useState("");
  const [canResend, setCanResend] = useState(false);
  const [verificationOpen, setVerificationOpen] = useState(false);
  const [verificationCode, setVerificationCode] = useState("");

  const authenticate = async (values) => {
    setBusy(true); setError(""); setResendMessage(""); setCanResend(false);
    setVerificationOpen(false); setVerificationCode("");
    try {
      const result = await api("/api/auth/login/", { method: "POST", body: values });
      await refreshCsrf();
      onAuthenticated(result.user);
      const next = searchParams.get("next");
      const returnPath = next?.startsWith("/") && !next.startsWith("//") && !["/", "/login", "/register"].includes(next) ? next : null;
      navigate(staffRole(result.user) ? "/dashboard" : returnPath || (result.user.role === "seeker" ? "/" : "/my-minglarent"));
    } catch (requestError) {
      const requestMessage = requestError.message || "Could not log in.";
      setError(requestMessage);
      if (requestError.data?.code === "EMAIL_NOT_VERIFIED") { setCanResend(true); setVerificationOpen(true); }
    } finally { setBusy(false); }
  };

  const resendVerification = async () => {
    const normalized = normalizeEmail(email);
    if (!normalized) return;
    setResendBusy(true); setResendMessage("");
    try {
      const result = await api("/api/auth/email-verification/resend/", { method: "POST", body: { email: normalized } });
      setResendMessage(result.message); setVerificationOpen(true);
    } catch (requestError) { setResendMessage(requestError.message || "Could not resend the verification code."); }
    finally { setResendBusy(false); }
  };

  const verifyFromLogin = async (event) => {
    event.preventDefault();
    if (verificationCode.length !== 6) return;
    setResendBusy(true); setError(""); setResendMessage("");
    try {
      const result = await api("/api/auth/email-verification/verify-code/", { method: "POST", body: { email: normalizeEmail(email), code: verificationCode } });
      setResendMessage(result.message); setVerificationOpen(false);
      await authenticate({ email: normalizeEmail(email), password });
    } catch (requestError) { setResendMessage(requestError.message || "The verification code could not be confirmed."); }
    finally { setResendBusy(false); }
  };

  const submit = async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    values.email = normalizeEmail(values.email);
    setError("");
    await authenticate({ email: values.email, password: values.password });
  };

  return (
    <main className="auth-page">
      <aside className="auth-side"><Link to="/" className="logo"><LogoMark /><span>MinglaRent</span></Link><div><h2>Welcome back.</h2><p>Log in to manage properties, rooms and requests, or to book your next stay.</p></div></aside>
      <section className="auth-main"><div className="auth-card">
        <Notice error>{error}</Notice>{resendMessage && <p className="sub" role="status">{resendMessage}</p>}
        <h1>Log in</h1><p className="sub">Admins, owners, property managers and seekers all sign in here.</p>
        <form className="auth-form" onSubmit={submit}>
          <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></div>
          <div className="field"><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={MIN_PASSWORD_LENGTH} required /></div>
          <button className="btn btn-accent" disabled={busy}>{busy ? "Please wait…" : "Log in"}</button>
        </form>
        {canResend && <><>{verificationOpen && <form className="auth-form" onSubmit={verifyFromLogin}><div className="field"><label htmlFor="login-verification-code">Verification code</label><input id="login-verification-code" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" value={verificationCode} onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="Enter the 6-digit code" required /></div><button className="btn btn-accent" disabled={resendBusy || verificationCode.length !== 6}>{resendBusy ? "Checking…" : "Verify and log in"}</button></form>}</><button type="button" className="btn btn-beige" onClick={resendVerification} disabled={busy || resendBusy || !email}>{resendBusy ? "Sending…" : "Resend verification code"}</button></>}
        <p className="switch">New here? <Link to="/register">Create an account</Link><br /><Link to="/forgot-password">Forgot your password?</Link></p>
      </div></section>
    </main>
  );
}
