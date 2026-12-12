import "./PreferencePanel.css";
import { useEffect, useRef, useState } from "react";
import { api } from "../services/api.js";
import Notice from "../components/common/Notice.jsx";

const EMPTY_FORM = {
  min_budget: "",
  max_budget: "",
  barangay: "",
  accommodation_type: "",
  number_of_occupants: 1,
  planned_stay_months: 1,
  destination_key: "",
  amenities: [],
  custom_tags: "",
  ruleTags: [],
  wants_visitors_allowed: false,
  has_pets: false,
  accepts_curfew: false,
};

const WEIGHTS = [
  ["Budget", "32%", "Monthly rent against your From/Up to range, with partial credit when close."],
  ["Location & proximity", "24%", "Preferred barangay plus distance to your important destination."],
  ["Type & capacity", "24%", "Accommodation type and available slots for your occupants."],
  ["Amenities & rules", "20%", "Wanted amenities plus visitors, pets, and other rules & policy compatibility."],
];

const BOOLEAN_RULES = [
  ["wants_visitors_allowed", "Need visitors allowed"],
  ["has_pets", "Have a pet / pets allowed"],
  ["accepts_curfew", "Accept a curfew"],
];

const TAG_RULES = [
  ["cooking_allowed", "Cooking allowed"],
  ["laundry_allowed", "Laundry allowed"],
  ["no_smoking", "No smoking"],
  ["female_only", "Female-only"],
  ["male_only", "Male-only"],
];

const RULES = [...BOOLEAN_RULES, ...TAG_RULES];
const BOOLEAN_RULE_KEYS = new Set(BOOLEAN_RULES.map(([key]) => key));
const TAG_RULE_LABELS = new Set(TAG_RULES.map(([, label]) => label));
const TAG_RULE_BY_KEY = new Map(TAG_RULES);

const splitTags = (raw) =>
  String(raw || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const formFrom = (preferences) => {
  const tags = Array.isArray(preferences?.custom_tags)
    ? preferences.custom_tags
    : [];
  const ruleTags = TAG_RULES.filter(([, label]) => tags.includes(label)).map(
    ([key]) => key,
  );
  const freeformTags = tags.filter((tag) => !TAG_RULE_LABELS.has(tag));
  return {
    ...EMPTY_FORM,
    ...(preferences || {}),
    min_budget: preferences?.min_budget ?? "",
    max_budget: preferences?.max_budget ?? "",
    amenities: [...(preferences?.amenities || [])],
    ruleTags,
    custom_tags: freeformTags.join(", "),
  };
};

export default function PreferencePanel({ open, onClose, onChanged }) {
  const [form, setForm] = useState(formFrom(null));
  const [options, setOptions] = useState({ barangays: [], types: [], landmarks: [], amenities: [] });
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setError("");
    setNotice("");
    api("/api/seeker/preferences/")
      .then((data) => {
        if (!active) return;
        setSaved(data.preferences || null);
        setForm(formFrom(data.preferences));
        setOptions(data.options || { barangays: [], types: [], landmarks: [], amenities: [] });
      })
      .catch((loadError) => active && setError(loadError.message));
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (event) => {
      if (event.key === "Escape") onCloseRef.current?.();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKey);
    closeRef.current?.focus();
    return () => {
      window.removeEventListener("keydown", handleKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  const update = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const toggle = (field, key) => setForm((current) => {
    const list = current[field] || [];
    return { ...current, [field]: list.includes(key) ? list.filter((item) => item !== key) : [...list, key] };
  });
  const toggleRule = (key) => setForm((current) => {
    if (BOOLEAN_RULE_KEYS.has(key)) {
      return { ...current, [key]: !current[key] };
    }
    const list = current.ruleTags || [];
    return {
      ...current,
      ruleTags: list.includes(key)
        ? list.filter((item) => item !== key)
        : [...list, key],
    };
  });

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const extraRuleLabels = (form.ruleTags || [])
        .map((key) => TAG_RULE_BY_KEY.get(key))
        .filter(Boolean);
      const { ruleTags: _ruleTags, ...payload } = form;
      const result = await api("/api/seeker/preferences/", {
        method: "PATCH",
        body: {
          ...payload,
          custom_tags: [...splitTags(form.custom_tags), ...extraRuleLabels],
          min_budget: form.min_budget === "" ? null : Number(form.min_budget),
          max_budget: form.max_budget === "" ? null : Number(form.max_budget),
          number_of_occupants: Number(form.number_of_occupants) || 1,
          planned_stay_months: Number(form.planned_stay_months) || 1,
        },
      });
      setSaved(result.preferences);
      setForm(formFrom(result.preferences));
      setNotice("Preferences saved. Match badges have been updated.");
      onChanged?.();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (!window.confirm("Reset your saved preferences? Match badges will be hidden until you save again.")) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/api/seeker/preferences/", { method: "DELETE" });
      setSaved(null);
      setForm(formFrom(null));
      setNotice("Preferences reset. Save again to reactivate match badges.");
      onChanged?.();
    } catch (resetError) {
      setError(resetError.message);
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="pref-modal-overlay"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose?.()}
    >
      <div
        className="pref-modal"
        id="preferences-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pref-modal-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="pref-modal-head">
          <div>
            <span className="eyebrow">Personal matching</span>
            <h2 id="pref-modal-title">My Preferences</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="pref-modal-close"
            aria-label="Close preferences"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <div className="pref-modal-body">
          <div className="pref-form-scroll">
            <form id="pref-form" className="pref-form" onSubmit={save}>
              <fieldset className="pref-section">
                <legend>Budget &amp; stay</legend>
                <div className="pref-fields">
                  <label><span>Monthly budget — From (₱)</span><input type="number" min="0" step="500" value={form.min_budget} onChange={(event) => update("min_budget", event.target.value)} /></label>
                  <label><span>Monthly budget — Up to (₱)</span><input type="number" min="0" step="500" value={form.max_budget} onChange={(event) => update("max_budget", event.target.value)} /></label>
                  <label><span>Number of occupants</span><input type="number" min="1" max="20" value={form.number_of_occupants} onChange={(event) => update("number_of_occupants", event.target.value)} /></label>
                  <label><span>Planned stay (months)</span><input type="number" min="1" max="24" value={form.planned_stay_months} onChange={(event) => update("planned_stay_months", event.target.value)} /></label>
                </div>
              </fieldset>

              <fieldset className="pref-section">
                <legend>Location &amp; type</legend>
                <div className="pref-fields">
                  <label><span>Preferred barangay</span><select value={form.barangay} onChange={(event) => update("barangay", event.target.value)}><option value="">Any barangay</option>{options.barangays.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
                  <label><span>Accommodation / room type</span><select value={form.accommodation_type} onChange={(event) => update("accommodation_type", event.target.value)}><option value="">Any type</option>{options.types.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
                  <label className="pref-span2"><span>Important destination</span><select value={form.destination_key} onChange={(event) => update("destination_key", event.target.value)}><option value="">No destination preference</option>{form.destination_key === "custom" && <option value="custom">{form.destination_label || "Custom pin"}</option>}{options.landmarks.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select><small>We measure straight-line distance from each property&apos;s saved pin.</small></label>
                </div>
              </fieldset>

              <fieldset className="pref-section">
                <legend>Amenities</legend>
                <div className="pref-chips">
                  {options.amenities.map((item) => {
                    const active = form.amenities.includes(item.key);
                    return (
                      <label key={item.key} className={`pref-chip${active ? " is-on" : ""}`}>
                        <input type="checkbox" checked={active} onChange={() => toggle("amenities", item.key)} />
                        <span>{item.label}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <fieldset className="pref-section">
                <legend>Rules &amp; policy</legend>
                <div className="pref-chips">
                  {RULES.map(([key, label]) => {
                    const active = BOOLEAN_RULE_KEYS.has(key) ? form[key] : form.ruleTags.includes(key);
                    return (
                      <label key={key} className={`pref-chip${active ? " is-on" : ""}`}>
                        <input type="checkbox" checked={active} onChange={() => toggleRule(key)} />
                        <span>{label}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <fieldset className="pref-section">
                <legend>Other specific needs (optional)</legend>
                <label className="pref-custom-tag">
                  <span>Custom keywords</span>
                  <input value={form.custom_tags} onChange={(event) => update("custom_tags", event.target.value)} placeholder="e.g. Near highway, Quiet street" />
                  <small>Comma-separated. We keyword-match these against listing details.</small>
                </label>
              </fieldset>

              {error && <Notice error>{error}</Notice>}
              {notice && <Notice>{notice}</Notice>}
            </form>
          </div>

          <aside className="pref-summary">
            <span className="eyebrow">How matching works</span>
            <h3>Your personal suitability score</h3>
            <ul className="pref-weights">
              {WEIGHTS.map(([label, weight, detail]) => (
                <li key={label}>
                  <div className="pref-weight-head"><strong>{label}</strong><em>{weight}</em></div>
                  <div className="pref-weight-track" aria-hidden="true"><span style={{ width: weight }} /></div>
                  <small>{detail}</small>
                </li>
              ))}
            </ul>
            <p className="pref-summary-note">{saved ? "Your saved preferences are active on property cards and listing pages." : "Save your preferences to activate match badges across MinglaRent."}</p>
          </aside>
        </div>

        <footer className="pref-modal-foot">
          <button type="button" className="btn btn-line" onClick={reset} disabled={busy}>Reset</button>
          <button type="submit" form="pref-form" className="btn btn-accent" disabled={busy}>{busy ? "Saving…" : "Save preferences"}</button>
        </footer>
      </div>
    </div>
  );
}
