import "./SuitabilityBadge.css";

function toneFor(score) {
  if (score >= 80) return "is-strong";
  if (score >= 60) return "is-good";
  return "is-low";
}

// The API sends `{ score, label, breakdown }`, but accept a bare numeric
// score too so a card never silently drops the badge on a shape change.
function scoreFrom(suitability) {
  if (typeof suitability === "number") return suitability;
  if (!suitability || typeof suitability !== "object") return null;
  const raw =
    suitability.score ?? suitability.matchScore ?? suitability.suitabilityScore;
  return raw == null ? null : Number(raw);
}

function SuitabilityBadge({ suitability, className = "" }) {
  const score = scoreFrom(suitability);
  if (score == null || !Number.isFinite(score)) return null;
  const displayScore = Math.max(0, Math.min(100, Math.round(score)));
  const label =
    typeof suitability === "object" && suitability?.label
      ? suitability.label
      : `${displayScore}% match`;
  return (
    <span
      className={`suitability-badge ${toneFor(displayScore)} ${className}`.trim()}
      title={`${label} based on your saved preferences`}
    >
      <span className="suitability-badge-dot" aria-hidden="true" />
      {displayScore}% match
    </span>
  );
}

export default SuitabilityBadge;
