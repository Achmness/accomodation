// Reusable horizontal status tabs (used for bookings, extensions and inquiries).

export default function RequestStatusTabs({
  tabs,
  active,
  counts = {},
  ariaLabel,
  onChange,
}) {
  return (
    <div className="req-tabs" role="tablist" aria-label={ariaLabel}>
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
          <em>{counts[key] ?? 0}</em>
        </button>
      ))}
    </div>
  );
}
