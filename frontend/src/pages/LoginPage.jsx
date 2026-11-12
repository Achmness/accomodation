import AuthPage from "../components/auth/AuthPage.jsx";

export default function LoginPage({ onAuthenticated }) {
  return <AuthPage mode="login" onAuthenticated={onAuthenticated} />;
}
