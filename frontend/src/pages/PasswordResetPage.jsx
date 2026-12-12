import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../services/api.js";
import Notice from "../components/common/Notice.jsx";
import LogoMark from "../components/layout/LogoMark.jsx";
import "./AuthLayout.css";
import "./PasswordResetPage.css";

export default function PasswordResetPage() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const submit = async (event) => {
    event.preventDefault(); setError(""); setMessage("");
    try {
      if (!token) {
        const result = await api("/api/auth/password-reset/request/", { method: "POST", body: { email } });
        setMessage(result.message);
      } else {
        if (password !== confirm) throw new Error("Passwords do not match.");
        const result = await api("/api/auth/password-reset/confirm/", { method: "POST", body: { token, password } });
        setMessage(result.message);
      }
    } catch (requestError) { setError(requestError.message); }
  };
  return <main className="auth-page password-reset-page"><aside className="auth-side"><Link to="/" className="logo"><LogoMark /><span>MinglaRent</span></Link></aside><section className="auth-main"><div className="auth-card"><Notice error>{error}</Notice><Notice>{message}</Notice><h1>{token ? "Choose a new password" : "Reset your password"}</h1><p className="sub">{token ? "Use at least 8 characters." : "We will email a secure, time-limited reset link if the account exists."}</p><form className="auth-form" onSubmit={submit}>{!token && <div className="field"><label htmlFor="reset-email">Email</label><input id="reset-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>}{token && <><div className="field"><label htmlFor="new-password">New password</label><input id="new-password" type="password" minLength="8" value={password} onChange={(e) => setPassword(e.target.value)} required /></div><div className="field"><label htmlFor="confirm-password">Confirm password</label><input id="confirm-password" type="password" minLength="8" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /></div></>}<button className="btn btn-accent">{token ? "Reset password" : "Send reset link"}</button></form><p className="switch"><Link to="/login">Back to log in</Link></p></div></section></main>;
}
