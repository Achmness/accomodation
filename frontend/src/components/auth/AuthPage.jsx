import "./AuthPage.css";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { api, refreshCsrf } from "../../services/api.js";
import Notice from "../common/Notice.jsx";
import LogoMark from "../layout/LogoMark.jsx";
import { staffRole } from "../../utils/app.js";
import {
  EMAIL_FORMAT_ERROR,
  emailValidationError,
  GMAIL_DOMAIN_ERROR,
  MIN_PASSWORD_LENGTH,
  normalizeEmail,
} from "../../utils/validation.js";

function AuthPage({ mode, onAuthenticated }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [password, setPassword] = useState("");
  const [demoAccounts, setDemoAccounts] = useState([]);
  const [ownerApplication, setOwnerApplication] = useState(null);
  const [reapplyName, setReapplyName] = useState("");
  const [reapplyPassword, setReapplyPassword] = useState("");
  const [reapplyConfirm, setReapplyConfirm] = useState("");
  const [reapplyBusy, setReapplyBusy] = useState(false);
  const [reapplyMessage, setReapplyMessage] = useState("");

  useEffect(() => {
    if (mode !== "login") return;
    api("/api/auth/demo-accounts/")
      .then((data) => setDemoAccounts(data.accounts || []))
      .catch(() => setDemoAccounts([]));
  }, [mode]);

  const authenticate = async (values) => {
    setBusy(true);
    setError("");
    setEmailError("");
    setOwnerApplication(null);
    setReapplyMessage("");
    try {
      const result = await api(`/api/auth/${mode}/`, {
        method: "POST",
        body: values,
      });
      await refreshCsrf();
      const application =
        result.user?.role === "owner" &&
        result.user.owner_application_status !== "approved"
          ? result.user
          : null;
      if (application) {
        setOwnerApplication(application);
        setReapplyName(application.name || "");
        return;
      }
      onAuthenticated(result.user);
      const next = searchParams.get("next");
      const returnPath =
        next?.startsWith("/") &&
        !next.startsWith("//") &&
        !["/", "/login", "/register"].includes(next)
          ? next
          : null;
      navigate(
        staffRole(result.user)
          ? "/dashboard"
          : returnPath ||
              (mode === "login" && result.user.role === "seeker"
                ? "/"
                : "/my-staybnb"),
      );
    } catch (requestError) {
      const requestMessage =
        requestError.message || "Could not complete the request.";
      const application = requestError.data?.owner_application_status
        ? requestError.data
        : null;
      if (application) {
        setOwnerApplication(application);
        setReapplyName(application.user?.name || "");
      } else if (mode === "register" && /gmail|email domain/i.test(requestMessage)) {
        setEmailError(GMAIL_DOMAIN_ERROR);
      } else if (mode === "register" && /valid email/i.test(requestMessage)) {
        setEmailError(EMAIL_FORMAT_ERROR);
      } else {
        setError(requestMessage);
      }
    } finally {
      setBusy(false);
    }
  };

  const reapply = async (event) => {
    event.preventDefault();
    setReapplyBusy(true);
    setReapplyMessage("");
    setError("");
    try {
      const result = await api("/api/auth/owner/reapply/", {
        method: "POST",
        body: {
          name: reapplyName,
          email,
          password: reapplyPassword,
          confirm: reapplyConfirm,
        },
      });
      setOwnerApplication(result.user);
      setReapplyPassword("");
      setReapplyConfirm("");
      setReapplyMessage("Your application has been resubmitted for review.");
    } catch (requestError) {
      setError(requestError.message || "Could not resubmit your application.");
    } finally {
      setReapplyBusy(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(
      new FormData(event.currentTarget).entries(),
    );
    values.email = normalizeEmail(values.email);
    const emailIssue =
      mode === "register" ? emailValidationError(values.email) : "";
    setEmailError(emailIssue);
    setError("");
    if (emailIssue) return;
    await authenticate(values);
  };

  const useDemoAccount = async (account) => {
    setEmail(account.email);
    setPassword(account.password);
    await authenticate({
      email: account.email,
      password: account.password,
    });
  };
  return (
    <main className="auth-page">
      <aside className="auth-side">
        <Link to="/" className="logo">
          <LogoMark />
          <span>Staybnb</span>
        </Link>
        <div>
          <h2>
            {mode === "login"
              ? "Welcome back."
              : (
                <>
                Find your place.
                <br />
                Or list and manage.
                </>
                )
            }
          </h2>
          <p>
            {mode === "login"
              ? "Log in to manage properties, rooms and requests, or to book your next stay."
              : "One account to find a place, or to put your property on the map."}
          </p>
        </div>
      </aside>
      <section className="auth-main">
        <div className="auth-card">
          <Notice error>{error}</Notice>
          {ownerApplication && (
            <section className="owner-application-notice" aria-live="polite">
              <Notice error={ownerApplication.owner_application_status === "rejected"}>
                {ownerApplication.owner_application_status === "pending"
                  ? "Your property owner account is currently under review. You will be able to access your Owner Dashboard once an administrator approves your account."
                  : "Your property owner application was not approved. Please review the reason below, update your information, and resubmit your application for review."}
              </Notice>
              {ownerApplication.owner_application_status === "rejected" && (
                <>
                  {ownerApplication.owner_rejection_reason && (
                    <p className="owner-application-reason">
                      <strong>Admin reason:</strong> {ownerApplication.owner_rejection_reason}
                    </p>
                  )}
                  <form className="owner-reapply-form" onSubmit={reapply}>
                    <h2>Resubmit your application</h2>
                    <label className="field">
                      <span>Full name</span>
                      <input
                        value={reapplyName}
                        onChange={(event) => setReapplyName(event.target.value)}
                        required
                        maxLength="80"
                      />
                    </label>
                    <label className="field">
                      <span>Confirm password</span>
                      <input
                        type="password"
                        value={reapplyPassword}
                        onChange={(event) => setReapplyPassword(event.target.value)}
                        minLength={MIN_PASSWORD_LENGTH}
                        required
                      />
                    </label>
                    <label className="field">
                      <span>Repeat password</span>
                      <input
                        type="password"
                        value={reapplyConfirm}
                        onChange={(event) => setReapplyConfirm(event.target.value)}
                        minLength={MIN_PASSWORD_LENGTH}
                        required
                      />
                    </label>
                    {reapplyMessage && <p role="status">{reapplyMessage}</p>}
                    <button className="btn btn-accent" disabled={reapplyBusy}>
                      {reapplyBusy ? "Resubmitting…" : "Resubmit application"}
                    </button>
                  </form>
                </>
              )}
            </section>
          )}
          <h1>{mode === "login" ? "Log in" : "Create your account"}</h1>
          <p className="sub">
            {mode === "login"
              ? "Admins, owners, property managers and seekers all sign in here."
              : "It takes less than a minute."}
          </p>
          <form className="auth-form" onSubmit={submit}>
            {mode === "register" && (
              <fieldset className="choice">
                <legend>I am a</legend>
                <label>
                  <input
                    type="radio"
                    name="role"
                    value="seeker"
                    defaultChecked
                  />{" "}
                  Seeker<small>Looking for a place</small>
                </label>
                <label>
                  <input type="radio" name="role" value="owner" /> Property
                  owner<small>I want to list</small>
                </label>
              </fieldset>
            )}
            {mode === "register" && (
              <div className="field">
                <label htmlFor="name">Full name</label>
                <input
                  id="name"
                  name="name"
                  autoComplete="name"
                  required
                  maxLength="80"
                />
              </div>
            )}
            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (emailError) setEmailError("");
                }}
                aria-invalid={Boolean(emailError)}
                aria-describedby={
                  emailError ? "register-email-error" : undefined
                }
                required
              />
              {emailError && (
                <span
                  className="field-error"
                  id="register-email-error"
                  role="alert"
                >
                  {emailError}
                </span>
              )}
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={MIN_PASSWORD_LENGTH}
                required
              />
            </div>
            {mode === "register" && (
              <div className="field">
                <label htmlFor="confirm">Confirm password</label>
                <input
                  id="confirm"
                  name="confirm"
                  type="password"
                  autoComplete="new-password"
                  minLength={MIN_PASSWORD_LENGTH}
                  required
                />
              </div>
            )}
            <button className="btn btn-accent" disabled={busy}>
              {busy
                ? "Please wait…"
                : mode === "login"
                  ? "Log in"
                  : "Create account"}
            </button>
          </form>
          {mode === "login" && demoAccounts.length > 0 && (
            <section className="demo-accounts" aria-labelledby="demo-accounts-title">
              <div className="demo-accounts-heading">
                <h2 id="demo-accounts-title">Demo Accounts</h2>
                <p>Log in immediately.</p>
              </div>
              <div className="demo-account-list">
                {demoAccounts.map((account) => (
                  <article className="demo-account" key={account.email}>
                    <div className="demo-account-details">
                      <strong>{account.role}</strong>
                      <span>{account.email}</span>
                      <code>{account.password}</code>
                    </div>
                    <button
                      type="button"
                      className="btn btn-beige demo-account-button"
                      onClick={() => useDemoAccount(account)}
                      disabled={busy}
                    >
                      {busy ? "Logging in…" : "Use demo account"}
                    </button>
                  </article>
                ))}
              </div>
            </section>
          )}
          <p className="switch">
            {mode === "login" ? (
              <>
                New here? <Link to="/register">Create an account</Link>
              </>
            ) : (
              <>
                Already registered? <Link to="/login">Log in</Link>
              </>
            )}
          </p>
        </div>
      </section>
    </main>
  );
}

export default AuthPage;
