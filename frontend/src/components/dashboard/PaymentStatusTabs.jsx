// Reusable payment status tab strip.
export default function PaymentStatusTabs({ tabs, active, counts = {}, onChange }) {
  return (
    <div className="pay-tabs" role="tablist" aria-label="Payment status">
      {tabs.map(([key, label]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={active === key}
          className={active === key ? "is-active" : ""}
          onClick={() => onChange(key)}
        >
          {label}
          <em>{counts[key] || 0}</em>
        </button>
      ))}
    </div>
  );
}
