import "./AuthPage.css";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useState } from "react";
import { api, refreshCsrf } from "../../services/api.js";
import Notice from "../common/Notice.jsx";
import LogoMark from "../layout/LogoMark.jsx";
import { staffRole } from "../../utils/app.js";

function AuthPage({ mode, onAuthenticated }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const values = Object.fromEntries(
      new FormData(event.currentTarget).entries(),
    );
    try {
      const result = await api(`/api/auth/${mode}/`, {
        method: "POST",
        body: values,
      });
      await refreshCsrf();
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
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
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
              : "Travel more. Or list and manage."}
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
                required
              />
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
                minLength="8"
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
                  minLength="8"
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
