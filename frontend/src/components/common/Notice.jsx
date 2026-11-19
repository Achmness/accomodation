import "./Notice.css";

function Notice({ children, error = false }) {
  if (!children) return null;
  return (
    <div className={`notice ${error ? "notice-error" : ""}`} role="status">
      {children}
    </div>
  );
}

export default Notice;
