import { useEffect, useState } from "react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { api, refreshCsrf } from "./services/api.js";
import { staffRole } from "./utils/app.js";
import Header from "./components/layout/Header.jsx";
import HomePage from "./pages/HomePage.jsx";
import PropertiesPage from "./pages/PropertiesPage.jsx";
import PropertyDetailsPage from "./pages/PropertyDetailsPage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import RegisterPage from "./pages/RegisterPage.jsx";
import DashboardPage from "./pages/dashboard/DashboardPage.jsx";
import SeekerDashboardPage from "./pages/seeker/SeekerDashboardPage.jsx";
import PaymentDashboardPage from "./pages/PaymentDashboardPage.jsx";
import EmailChangeConfirmationPage from "./pages/EmailChangeConfirmationPage.jsx";
import ComparisonPage from "./pages/ComparisonPage.jsx";
import ComparisonTray from "./components/comparison/ComparisonTray.jsx";
import PasswordResetPage from "./pages/PasswordResetPage.jsx";
import VerifyEmailPage from "./pages/VerifyEmailPage.jsx";
import { clearFavoriteScope } from "./utils/stays.js";

function LegacySeekerRoute() {
  const location = useLocation();
  return (
    <Navigate
      to={`/my-minglarent${location.search}${location.hash}`}
      replace
    />
  );
}

function RoleDashboardRoute({ user, authLoaded, onLogout, onUserUpdate, role }) {
  if (!authLoaded) return <main className="page-loading">Loading…</main>;
  if (role === "seeker") {
    return user?.role === "seeker" ? (
      <SeekerDashboardPage user={user} onLogout={onLogout} onUserUpdate={onUserUpdate} />
    ) : (
      <Navigate to={user ? "/dashboard" : "/login"} replace />
    );
  }
  return user && user.role === role ? (
    <DashboardPage user={user} onLogout={onLogout} onUserUpdate={onUserUpdate} />
  ) : (
    <Navigate to={user ? (staffRole(user) ? "/dashboard" : "/my-minglarent") : "/login"} replace />
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [authLoaded, setAuthLoaded] = useState(false);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    refreshCsrf()
      .then(() => api("/api/auth/me/"))
      .then((data) => setUser(data.user))
      .catch(() => setUser(null))
      .finally(() => setAuthLoaded(true));
  }, []);
  const logout = async () => {
    try {
      await api("/api/auth/logout/", { method: "POST", body: {} });
      await refreshCsrf();
      clearFavoriteScope("guest");
      setUser(null);
      navigate("/");
    } catch (error) {
      window.alert(error.message);
    }
  };
  const standalone =
    pathname === "/login" ||
    pathname === "/register" ||
    pathname.startsWith("/email-change/confirm") ||
    pathname.startsWith("/verify-email") ||
    pathname.startsWith("/forgot-password") ||
    pathname.startsWith("/reset-password") ||
    pathname === "/my-minglarent" ||
    pathname === "/my-staybnb" ||
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/admin/dashboard") ||
    pathname.startsWith("/owner/dashboard") ||
    pathname.startsWith("/staff/dashboard") ||
    pathname.startsWith("/seeker/dashboard");
  return (
    <>
      {!standalone && <Header user={user} onLogout={logout} />}
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route
          path="/email-change/confirm/"
          element={<EmailChangeConfirmationPage onUserUpdate={setUser} />}
        />
        <Route path="/verify-email/" element={<VerifyEmailPage />} />
        <Route path="/forgot-password" element={<PasswordResetPage />} />
        <Route path="/reset-password/" element={<PasswordResetPage />} />
        <Route path="/properties" element={<PropertiesPage user={user} />} />
        <Route path="/compare" element={<ComparisonPage />} />
        <Route path="/payments" element={authLoaded ? <PaymentDashboardPage user={user} /> : <main className="page-loading">Loading…</main>} />
        <Route
          path="/properties/:id"
          element={<PropertyDetailsPage user={user} />}
        />
        <Route
          path="/login"
          element={
            authLoaded ? (
              <LoginPage onAuthenticated={setUser} />
            ) : (
              <main className="page-loading">Loading…</main>
            )
          }
        />
        <Route
          path="/register"
          element={
            authLoaded ? (
              <RegisterPage onAuthenticated={setUser} />
            ) : (
              <main className="page-loading">Loading…</main>
            )
          }
        />
        <Route
          path="/my-minglarent"
          element={
            authLoaded ? (
              user?.role === "seeker" ? (
                <SeekerDashboardPage
                  user={user}
                  onLogout={logout}
                  onUserUpdate={setUser}
                />
              ) : (
                <Navigate to={user ? "/dashboard" : "/login"} replace />
              )
            ) : (
              <main className="page-loading">Loading…</main>
            )
          }
        />
        <Route path="/my-staybnb" element={<LegacySeekerRoute />} />
        <Route path="/admin/dashboard" element={<RoleDashboardRoute user={user} authLoaded={authLoaded} onLogout={logout} onUserUpdate={setUser} role="admin" />} />
        <Route path="/owner/dashboard" element={<RoleDashboardRoute user={user} authLoaded={authLoaded} onLogout={logout} onUserUpdate={setUser} role="owner" />} />
        <Route path="/staff/dashboard" element={<RoleDashboardRoute user={user} authLoaded={authLoaded} onLogout={logout} onUserUpdate={setUser} role="staff" />} />
        <Route path="/seeker/dashboard" element={<RoleDashboardRoute user={user} authLoaded={authLoaded} onLogout={logout} onUserUpdate={setUser} role="seeker" />} />
        <Route
          path="/dashboard"
          element={
            authLoaded ? (
              staffRole(user) ? (
                <DashboardPage user={user} onLogout={logout} onUserUpdate={setUser} />
              ) : (
                <Navigate to="/login" replace />
              )
            ) : (
              <main className="page-loading">Loading…</main>
            )
          }
        />
        <Route
          path="*"
          element={
            <main className="container content-page">
              <h1>Page not found</h1>
              <Link to="/">Return home</Link>
            </main>
          }
        />
      </Routes>
      <ComparisonTray />
    </>
  );
}
