import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../services/api.js";
import "./AuthLayout.css";
import "./VerifyEmailPage.css";

export default function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [email, setEmail] = useState(params.get("email") || "");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("Enter the 6-digit code sent to your Gmail address.");
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resendMessage, setResendMessage] = useState("");

  useEffect(() => {
    if (!token) return;
    let active = true;
    api(`/api/auth/email-verification/verify/?token=${encodeURIComponent(token)}`)
      .then((result) => {
        if (active) {
          setVerified(true);
          setMessage("Your Gmail is verified. Your account is awaiting approval before you can log in.");
        }
      })
      .catch((error) => active && setMessage(error.message));
    return () => { active = false; };
  }, [token]);

  const submitCode = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await api("/api/auth/email-verification/verify-code/", {
        method: "POST",
        body: token ? { token, code } : { email, code },
      });
      setVerified(true);
      setMessage(result.message);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setBusy(true);
    setResendMessage("");
    try {
      const result = await api("/api/auth/email-verification/resend/", {
        method: "POST",
        body: token ? { token } : { email },
      });
      setResendMessage(result.message);
    } catch (error) {
      setResendMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page verify-email-page">
      <section className="auth-main" style={{ gridColumn: "1 / -1" }}>
        <div className="auth-card">
          <h1>{verified ? "Email verified" : "Verify your email"}</h1>
          <p className="sub">{message}</p>
          {!verified && (
            <form className="auth-form" onSubmit={submitCode}>
              <div className="field">
                <label htmlFor="verification-email">Gmail address</label>
                <input id="verification-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required={!token} />
              </div>
              <div className="field">
                <label htmlFor="verification-code">6-digit verification code</label>
                <input id="verification-code" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} required />
              </div>
              <button className="btn btn-accent" disabled={busy || code.length !== 6}>{busy ? "Checking…" : "Verify email"}</button>
            </form>
          )}
          {!verified && (
            <button type="button" className="btn btn-beige" onClick={resend} disabled={busy || (!email && !token)}>
              {busy ? "Sending…" : "Resend verification code"}
            </button>
          )}
          {resendMessage && <p className="sub">{resendMessage}</p>}
          {verified && <Link className="btn btn-accent" to="/login">Continue to log in</Link>}
        </div>
      </section>
    </main>
  );
}
