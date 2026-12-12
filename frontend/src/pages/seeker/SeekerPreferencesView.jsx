import Notice from "../../components/common/Notice.jsx";
import { PREFERENCE_WEIGHTS, ViewHead } from "../../components/seeker/SeekerShared.jsx";

export default function SeekerPreferencesView({
  preferenceForm,
  updatePreference,
  togglePreferenceList,
  preferenceOptions,
  preferenceError,
  preferenceNotice,
  preferenceBusy,
  onSavePreferences,
  onResetPreferences,
  savedPreferences,
}) {
  return (
    <section className="seeker-view seeker-prefs-view">
      <ViewHead
        eyebrow="Stays"
        title="Preferences"
        subtitle="Tell us what you are looking for and we will score every listing from 0–100% match."
      />
      <div className="seeker-prefs-layout">
        <form className="seeker-form seeker-prefs-form" onSubmit={onSavePreferences}>
          <fieldset className="seeker-prefs-group">
            <legend>Budget &amp; stay</legend>
            <div className="seeker-prefs-grid">
              <label className="field">
                <span>Monthly budget — From (₱)</span>
                <input
                  type="number"
                  min="0"
                  step="500"
                  placeholder="e.g. 2500"
                  value={preferenceForm.min_budget}
                  onChange={(event) => updatePreference("min_budget", event.target.value)}
                />
              </label>
              <label className="field">
                <span>Monthly budget — Up to (₱)</span>
                <input
                  type="number"
                  min="0"
                  step="500"
                  placeholder="e.g. 6000"
                  value={preferenceForm.max_budget}
                  onChange={(event) => updatePreference("max_budget", event.target.value)}
                />
              </label>
              <label className="field">
                <span>Number of occupants</span>
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={preferenceForm.number_of_occupants}
                  onChange={(event) =>
                    updatePreference("number_of_occupants", event.target.value)
                  }
                />
                <small className="seeker-field-help">
                  Matched against available room slots.
                </small>
              </label>
              <label className="field">
                <span>Planned stay (months)</span>
                <input
                  type="number"
                  min="1"
                  max="24"
                  value={preferenceForm.planned_stay_months}
                  onChange={(event) =>
                    updatePreference("planned_stay_months", event.target.value)
                  }
                />
                <small className="seeker-field-help">
                  Pre-fills the rental duration on booking cards.
                </small>
              </label>
            </div>
          </fieldset>

          <fieldset className="seeker-prefs-group">
            <legend>Location &amp; type</legend>
            <div className="seeker-prefs-grid">
              <label className="field">
                <span>Preferred barangay</span>
                <select
                  value={preferenceForm.barangay}
                  onChange={(event) => updatePreference("barangay", event.target.value)}
                >
                  <option value="">Any barangay</option>
                  {preferenceOptions.barangays.map((barangay) => (
                    <option key={barangay} value={barangay}>
                      {barangay}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Accommodation / room type</span>
                <select
                  value={preferenceForm.accommodation_type}
                  onChange={(event) =>
                    updatePreference("accommodation_type", event.target.value)
                  }
                >
                  <option value="">Any type</option>
                  {preferenceOptions.types.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field seeker-prefs-span2">
                <span>Important destination</span>
                <select
                  value={preferenceForm.destination_key}
                  onChange={(event) =>
                    updatePreference("destination_key", event.target.value)
                  }
                >
                  <option value="">No destination preference</option>
                  {preferenceForm.destination_key === "custom" && (
                    <option value="custom">
                      {preferenceForm.destination_label || "Custom pin"}
                    </option>
                  )}
                  {preferenceOptions.landmarks.map((landmark) => (
                    <option key={landmark.key} value={landmark.key}>
                      {landmark.label}
                    </option>
                  ))}
                </select>
                <small className="seeker-field-help">
                  We measure straight-line distance from each property&apos;s saved pin.
                </small>
              </label>
            </div>
          </fieldset>

          <fieldset className="seeker-prefs-group">
            <legend>Wanted amenities</legend>
            <div className="seeker-prefs-choices seeker-prefs-choices--amenities">
              {preferenceOptions.amenities.map((amenity) => {
                const checked = preferenceForm.amenities.includes(amenity.key);
                return (
                  <label
                    key={amenity.key}
                    className={`seeker-prefs-choice${checked ? " is-on" : ""}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePreferenceList("amenities", amenity.key)}
                    />
                    <span>{amenity.label}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="seeker-prefs-group">
            <legend>House rules</legend>
            <div className="seeker-prefs-choices">
              <label
                className={`seeker-prefs-choice${
                  preferenceForm.wants_visitors_allowed ? " is-on" : ""
                }`}
              >
                <input
                  type="checkbox"
                  checked={preferenceForm.wants_visitors_allowed}
                  onChange={(event) =>
                    updatePreference("wants_visitors_allowed", event.target.checked)
                  }
                />
                <span>Need visitors allowed</span>
              </label>
              <label
                className={`seeker-prefs-choice${
                  preferenceForm.has_pets ? " is-on" : ""
                }`}
              >
                <input
                  type="checkbox"
                  checked={preferenceForm.has_pets}
                  onChange={(event) =>
                    updatePreference("has_pets", event.target.checked)
                  }
                />
                <span>Have a pet / pets allowed</span>
              </label>
              <label
                className={`seeker-prefs-choice${
                  preferenceForm.accepts_curfew ? " is-on" : ""
                }`}
              >
                <input
                  type="checkbox"
                  checked={preferenceForm.accepts_curfew}
                  onChange={(event) =>
                    updatePreference("accepts_curfew", event.target.checked)
                  }
                />
                <span>Accept a curfew</span>
              </label>
            </div>
          </fieldset>

          <fieldset className="seeker-prefs-group">
            <legend>Other specific needs (optional)</legend>
            <label className="field">
              <span>Custom keywords</span>
              <input
                value={preferenceForm.custom_tags}
                onChange={(event) =>
                  updatePreference("custom_tags", event.target.value)
                }
                placeholder="e.g. Female only, Sub-meter, Near highway"
              />
              <small className="seeker-field-help">
                Comma-separated. We keyword-match these against each
                listing&apos;s tags, description, rules, and rooms.
              </small>
            </label>
          </fieldset>

          {preferenceError && <Notice error>{preferenceError}</Notice>}
          {preferenceNotice && <Notice>{preferenceNotice}</Notice>}

          <div className="seeker-form-actions seeker-prefs-actions">
            <button
              type="button"
              className="btn btn-line"
              onClick={onResetPreferences}
              disabled={preferenceBusy}
            >
              Reset
            </button>
            <button className="btn btn-accent" type="submit" disabled={preferenceBusy}>
              {preferenceBusy ? "Saving…" : "Save preferences"}
            </button>
          </div>
        </form>

        <aside className="seeker-prefs-aside">
          <span className="eyebrow">How matching works</span>
          <h2>Your personal suitability score</h2>
          <ul>
            {PREFERENCE_WEIGHTS.map(([label, weight, detail]) => (
              <li key={label}>
                <span>
                  <strong>{label}</strong>
                  <em>{weight}</em>
                </span>
                <small>{detail}</small>
              </li>
            ))}
          </ul>
          <p>
            {savedPreferences
              ? "Your saved preferences are active on property cards and listing pages."
              : "Save your preferences to activate match badges across MinglaRent."}
          </p>
        </aside>
      </div>
    </section>
  );
}
