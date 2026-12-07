import "./SuitabilityBadge.css";

function toneFor(score) {
  if (score >= 80) return "is-strong";
  if (score >= 60) return "is-good";
  return "is-low";
}

function SuitabilityBadge({ suitability, className = "" }) {
  const score = Number(suitability?.score);
  if (suitability?.score == null || !Number.isFinite(score)) return null;
  return (
    <span
      className={`suitability-badge ${toneFor(score)} ${className}`.trim()}
      title={
        suitability.label
          ? `${suitability.label} based on your saved preferences`
          : "Match based on your saved preferences"
      }
    >
      <span className="suitability-badge-dot" aria-hidden="true" />
      {score}% match
    </span>
  );
}

export default SuitabilityBadge;
