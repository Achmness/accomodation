import "./EmailChangeConfirmationPage.css";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api.js";

export default function EmailChangeConfirmationPage({ onUserUpdate }) {
  const token = new URLSearchParams(window.location.hash.slice(1)).get("token") || "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const confirmChange = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await api("/api/auth/email-change/confirm/", {
        method: "POST",
        body: { token },
      });
      const currentSession = await api("/api/auth/me/").catch(() => null);
      if (currentSession?.user) onUserUpdate?.(currentSession.user);
      setMessage(result.message);
      window.history.replaceState(null, "", window.location.pathname);
    } catch (confirmationError) {
      setError(confirmationError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="email-confirm-page container content-page">
      <section className="email-confirm-card panel">
        <p className="eyebrow">Account security</p>
        <h1>Confirm your email change</h1>
        {!token && <p className="email-confirm-error" role="alert">This confirmation link is missing its token.</p>}
        {error && <p className="email-confirm-error" role="alert">{error}</p>}
        {message ? (
          <>
            <p className="email-confirm-success" role="status">{message}</p>
            <p>You can continue using MinglaRent. Sign in with the new email address next time.</p>
            <Link className="btn btn-accent" to="/">Continue to MinglaRent</Link>
          </>
        ) : (
          <>
            <p>Confirm that you want to use the new email address as your MinglaRent login.</p>
            <button className="btn btn-accent" type="button" onClick={confirmChange} disabled={!token || busy}>
              {busy ? "Confirming…" : "Confirm email address"}
            </button>
          </>
        )}
      </section>
    </main>
  );
}
