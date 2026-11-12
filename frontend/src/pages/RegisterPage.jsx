import AuthPage from "../components/auth/AuthPage.jsx";

export default function RegisterPage({ onAuthenticated }) {
  return <AuthPage mode="register" onAuthenticated={onAuthenticated} />;
}
