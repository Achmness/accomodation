import "./PreferencePanel.css";
import { useEffect, useState } from "react";
import { api } from "../../services/api.js";
import Notice from "../common/Notice.jsx";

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
  wants_visitors_allowed: false,
  has_pets: false,
  accepts_curfew: false,
};

const WEIGHTS = [
  ["Budget", "32%", "Monthly rent against your From/Up to range, with partial credit when close."],
  ["Location & proximity", "24%", "Preferred barangay plus distance to your important destination."],
  ["Type & capacity", "24%", "Accommodation type and available slots for your occupants."],
  ["Amenities & rules", "20%", "Wanted amenities plus visitor, pet, and curfew compatibility."],
];

const formFrom = (preferences) => ({
  ...EMPTY_FORM,
  ...(preferences || {}),
  min_budget: preferences?.min_budget ?? "",
  max_budget: preferences?.max_budget ?? "",
  amenities: [...(preferences?.amenities || [])],
  custom_tags: (preferences?.custom_tags || []).join(", "),
});

export default function PreferencePanel({ onChanged }) {
  const [form, setForm] = useState(formFrom(null));
  const [options, setOptions] = useState({ barangays: [], types: [], landmarks: [], amenities: [] });
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    api("/api/seeker/preferences/")
      .then((data) => {
        if (!active) return;
        setSaved(data.preferences || null);
        setForm(formFrom(data.preferences));
        setOptions(data.options || { barangays: [], types: [], landmarks: [], amenities: [] });
      })
      .catch((loadError) => active && setError(loadError.message));
    return () => { active = false; };
  }, []);

  const update = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const toggle = (field, key) => setForm((current) => {
    const list = current[field] || [];
    return { ...current, [field]: list.includes(key) ? list.filter((item) => item !== key) : [...list, key] };
  });

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api("/api/seeker/preferences/", {
        method: "PATCH",
        body: {
          ...form,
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

  return (
    <div className="preference-panel-grid">
      <form className="preference-panel-form" onSubmit={save}>
        <fieldset>
          <legend>Budget &amp; stay</legend>
          <div className="preference-panel-fields">
            <label><span>Monthly budget — From (₱)</span><input type="number" min="0" step="500" value={form.min_budget} onChange={(event) => update("min_budget", event.target.value)} /></label>
            <label><span>Monthly budget — Up to (₱)</span><input type="number" min="0" step="500" value={form.max_budget} onChange={(event) => update("max_budget", event.target.value)} /></label>
            <label><span>Number of occupants</span><input type="number" min="1" max="20" value={form.number_of_occupants} onChange={(event) => update("number_of_occupants", event.target.value)} /></label>
            <label><span>Planned stay (months)</span><input type="number" min="1" max="24" value={form.planned_stay_months} onChange={(event) => update("planned_stay_months", event.target.value)} /></label>
          </div>
        </fieldset>
        <fieldset>
          <legend>Location &amp; type</legend>
          <div className="preference-panel-fields">
            <label><span>Preferred barangay</span><select value={form.barangay} onChange={(event) => update("barangay", event.target.value)}><option value="">Any barangay</option>{options.barangays.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
            <label><span>Accommodation / room type</span><select value={form.accommodation_type} onChange={(event) => update("accommodation_type", event.target.value)}><option value="">Any type</option>{options.types.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
            <label className="preference-panel-span2"><span>Important destination</span><select value={form.destination_key} onChange={(event) => update("destination_key", event.target.value)}><option value="">No destination preference</option>{form.destination_key === "custom" && <option value="custom">{form.destination_label || "Custom pin"}</option>}{options.landmarks.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select><small>We measure straight-line distance from each property&apos;s saved pin.</small></label>
          </div>
        </fieldset>
        <fieldset><legend>Wanted amenities</legend><div className="preference-panel-choices">{options.amenities.map((item) => <label key={item.key} className={form.amenities.includes(item.key) ? "is-on" : ""}><input type="checkbox" checked={form.amenities.includes(item.key)} onChange={() => toggle("amenities", item.key)} /><span>{item.label}</span></label>)}</div></fieldset>
        <fieldset><legend>House rules</legend><div className="preference-panel-choices">{[["wants_visitors_allowed", "Need visitors allowed"], ["has_pets", "Have a pet / pets allowed"], ["accepts_curfew", "Accept a curfew"]].map(([key, label]) => <label key={key} className={form[key] ? "is-on" : ""}><input type="checkbox" checked={form[key]} onChange={(event) => update(key, event.target.checked)} /><span>{label}</span></label>)}</div></fieldset>
        <fieldset><legend>Other specific needs (optional)</legend><label><span>Custom keywords</span><input value={form.custom_tags} onChange={(event) => update("custom_tags", event.target.value)} placeholder="e.g. Female only, Sub-meter, Near highway" /><small>Comma-separated. We keyword-match these against listing details.</small></label></fieldset>
        {error && <Notice error>{error}</Notice>}
        {notice && <Notice>{notice}</Notice>}
        <div className="preference-panel-actions"><button type="button" className="btn btn-line" onClick={reset} disabled={busy}>Reset</button><button className="btn btn-accent" disabled={busy}>{busy ? "Saving…" : "Save preferences"}</button></div>
      </form>
      <aside className="preference-panel-aside"><span className="eyebrow">How matching works</span><h3>Your personal suitability score</h3><ul>{WEIGHTS.map(([label, weight, detail]) => <li key={label}><span><strong>{label}</strong><em>{weight}</em></span><small>{detail}</small></li>)}</ul><p>{saved ? "Your saved preferences are active on property cards and listing pages." : "Save your preferences to activate match badges across Staybnb."}</p></aside>
    </div>
  );
}
