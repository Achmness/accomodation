import { useState } from "react";
import LocationPicker from "../maps/LocationPicker.jsx";
import { TYPES } from "../../utils/app.js";

emptyProperty = {
  name: "",
  type: TYPES[0],
  description: "",
  facilities: "",
  rules: "",
  address: "",
  city: "",
  price: "",
  lat: "",
  lng: "",
  status: "active",
  featured: false,
};

function PropertyEditor({
  property,
  types,
  owners,
  isAdmin,
  onSave,
  onCancel,
  saving,
}) {
  const [values, setValues] = useState(
    property ? { ...property } : { ...emptyProperty },
  );
  const [image, setImage] = useState(null);
  const canEditDetails = !property || property.permissions?.details;
  const canEditLocation = !property || property.permissions?.location;
  const canManage = !property || property.permissions?.manage;
  const set = (key, value) => setValues((old) => ({ ...old, [key]: value }));
  const submit = (event) => {
    event.preventDefault();
    const form = new FormData();
    Object.entries(values).forEach(([key, value]) => {
      if (
        [
          "id",
          "owner_name",
          "rooms",
          "available",
          "occupied",
          "maintenance",
          "room_list",
          "permissions",
          "image",
        ].includes(key) ||
        (key === "owner_id" && property)
      )
        return;
      form.append(key, value ?? "");
    });
    if (image) form.append("image", image);
    onSave(form, property?.id);
  };
  return (
    <form className="editor-form" onSubmit={submit}>
      <div className="section-heading">
        <h2>{property ? "Edit property" : "Add a property"}</h2>
        {onCancel && (
          <button type="button" className="text-link" onClick={onCancel}>
            Close
          </button>
        )}
      </div>
      <div className="form-grid">
        {isAdmin && !property && (
          <label>
            Property owner
            <select
              required
              value={values.owner_id || ""}
              onChange={(event) => set("owner_id", event.target.value)}
            >
              <option value="">Select an owner</option>
              {owners.map((owner) => (
                <option key={owner.id} value={owner.id}>
                  {owner.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {canEditDetails && (
          <>
            <label>
              Property name
              <input
                required
                value={values.name || ""}
                onChange={(event) => set("name", event.target.value)}
              />
            </label>
            <label>
              Type
              <select
                value={values.type || TYPES[0]}
                onChange={(event) => set("type", event.target.value)}
              >
                {(types || TYPES).map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </label>
            <label>
              Monthly rent
              <input
                type="number"
                min="0"
                value={values.price ?? ""}
                onChange={(event) => set("price", event.target.value)}
              />
            </label>
            <label>
              Address
              <input
                value={values.address || ""}
                onChange={(event) => set("address", event.target.value)}
              />
            </label>
            <label>
              City
              <input
                value={values.city || ""}
                onChange={(event) => set("city", event.target.value)}
              />
            </label>
            <label className="wide-field">
              Description
              <textarea
                rows="3"
                value={values.description || ""}
                onChange={(event) => set("description", event.target.value)}
              />
            </label>
            <label>
              Facilities (one per line)
              <textarea
                rows="3"
                value={values.facilities || ""}
                onChange={(event) => set("facilities", event.target.value)}
              />
            </label>
            <label>
              House rules (one per line)
              <textarea
                rows="3"
                value={values.rules || ""}
                onChange={(event) => set("rules", event.target.value)}
              />
            </label>
            <label>
              Photo
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp"
                onChange={(event) => setImage(event.target.files[0] || null)}
              />
            </label>
          </>
        )}
        {canEditLocation && (
          <>
            <label>
              Latitude
              <input
                type="number"
                step="any"
                min="-90"
                max="90"
                value={values.lat ?? ""}
                onChange={(event) => set("lat", event.target.value)}
              />
            </label>
            <label>
              Longitude
              <input
                type="number"
                step="any"
                min="-180"
                max="180"
                value={values.lng ?? ""}
                onChange={(event) => set("lng", event.target.value)}
              />
            </label>
          </>
        )}
        {canEditLocation && (
          <div className="wide-field">
            <span className="field-label">Location pin</span>
            <LocationPicker
              lat={values.lat}
              lng={values.lng}
              onPick={(lat, lng) => {
                set("lat", lat.toFixed(6));
                set("lng", lng.toFixed(6));
              }}
            />
          </div>
        )}
        {canManage && (
          <label>
            Status
            <select
              value={values.status || "active"}
              onChange={(event) => set("status", event.target.value)}
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
        )}
        {isAdmin && (
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={Boolean(values.featured)}
              onChange={(event) => set("featured", event.target.checked)}
            />{" "}
            Feature this property
          </label>
        )}
      </div>
      <button className="btn btn-dark" disabled={saving}>
        {saving ? "Saving…" : "Save property"}
      </button>
    </form>
  );
}

export default PropertyEditor;
