import "./PropertyEditor.css";
import { useEffect, useState } from "react";
import LocationPicker from "../maps/LocationPicker.jsx";
import { TYPES } from "../../utils/app.js";
import {
  clampToMinglanilla,
  isOutsideMinglanilla,
  MINGLANILLA_CITY,
  MINGLANILLA_CLAMP_MESSAGE,
} from "../../utils/location.js";
import {
  imageSizeErrorMessage,
  isImageWithinSizeLimit,
  MAX_IMAGE_SIZE_MB,
  oversizedImages,
} from "../../utils/images.js";

const emptyProperty = {
  name: "",
  type: TYPES[0],
  description: "",
  facilities: "",
  rules: "",
  custom_tags: "",
  address: "",
  city: "Minglanilla",
  price: "",
  max_occupants: 1,
  bedrooms: 0,
  bathrooms: 0,
  lat: "",
  lng: "",
  status: "active",
};

function PropertyEditor({
  property,
  types,
  owners,
  isAdmin,
  onSave,
  onPhotoUpdate,
  onCancel,
  saving,
}) {
  const [values, setValues] = useState(
    property
      ? { ...property, status: property.status || "active" }
      : { ...emptyProperty, status: "active" },
  );
  const [photos, setPhotos] = useState([]);
  const [photoError, setPhotoError] = useState("");
  const [locationError, setLocationError] = useState("");
  const [locationNotice, setLocationNotice] = useState("");
  const canEditDetails = !property || property.permissions?.details;
  const canEditLocation = !property || property.permissions?.location;
  const canManage = !property || property.permissions?.manage;
  const set = (key, value) => setValues((old) => ({ ...old, [key]: value }));
  const selectPhotos = (fileList) => {
    const files = Array.from(fileList || []).slice(0, 1);
    const tooLarge = oversizedImages(files);
    setPhotos(files.filter(isImageWithinSizeLimit));
    setPhotoError(tooLarge.length ? imageSizeErrorMessage(tooLarge) : "");
  };
  const updateCoordinate = (key, value) => {
    setLocationError("");
    const next = { ...values, [key]: value };
    if (next.lat !== "" && next.lat != null && next.lng !== "" && next.lng != null) {
      const lat = Number(next.lat);
      const lng = Number(next.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng) && isOutsideMinglanilla(lat, lng)) {
        const clamped = clampToMinglanilla(lat, lng);
        next.lat = clamped.lat.toFixed(6);
        next.lng = clamped.lng.toFixed(6);
        setLocationNotice(MINGLANILLA_CLAMP_MESSAGE);
      } else {
        setLocationNotice("");
      }
    } else {
      setLocationNotice("");
    }
    setValues(next);
  };

  useEffect(() => {
    const next = property
      ? { ...property, status: property.status || "active" }
      : { ...emptyProperty, status: "active" };
    const outside = isOutsideMinglanilla(next.lat, next.lng);
    if (outside) {
      const clamped = clampToMinglanilla(next.lat, next.lng);
      next.lat = clamped.lat.toFixed(6);
      next.lng = clamped.lng.toFixed(6);
    }
    setValues(next);
    setLocationError("");
    setLocationNotice(outside ? MINGLANILLA_CLAMP_MESSAGE : "");
  }, [property]);

  const submit = (event) => {
    event.preventDefault();
    setLocationError("");
    setLocationNotice("");
    const city = String(values.city || "").trim();
    if (city && city.toLowerCase() !== MINGLANILLA_CITY.toLowerCase()) {
      setLocationError(
        "Staybnb only serves Minglanilla, Cebu. Change the city to Minglanilla before saving.",
      );
      return;
    }
    const hasLat = values.lat !== "" && values.lat != null;
    const hasLng = values.lng !== "" && values.lng != null;
    if (hasLat !== hasLng) {
      setLocationError("Enter both latitude and longitude, or leave both blank.");
      return;
    }
    if (hasLat && hasLng) {
      const lat = Number(values.lat);
      const lng = Number(values.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        setLocationError("Enter valid latitude and longitude coordinates.");
        return;
      }
      const clamped = clampToMinglanilla(lat, lng);
      if (clamped.wasClamped) {
        set("lat", clamped.lat.toFixed(6));
        set("lng", clamped.lng.toFixed(6));
        setLocationNotice(MINGLANILLA_CLAMP_MESSAGE);
        return;
      }
    }
    const tooLarge = oversizedImages(photos);
    if (tooLarge.length) {
      setPhotoError(imageSizeErrorMessage(tooLarge));
      return;
    }
    setPhotoError("");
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
          "images",
          "featured",
          "status",
        ].includes(key) ||
        (key === "owner_id" && property)
      )
        return;
      form.append(key, value ?? "");
    });
    form.append("status", property ? (values.status || "active") : "active");
    if (photos[0]) {
      form.append("replace_cover", "1");
      form.append("images", photos[0]);
    }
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
            {values.type === "House" && <>
              <label>Maximum occupants<input type="number" min="1" max="30" value={values.max_occupants ?? 1} onChange={(event) => set("max_occupants", event.target.value)} required /></label>
              <label>Bedrooms<input type="number" min="0" value={values.bedrooms ?? 0} onChange={(event) => set("bedrooms", event.target.value)} /></label>
              <label>Bathrooms<input type="number" min="0" value={values.bathrooms ?? 0} onChange={(event) => set("bathrooms", event.target.value)} /></label>
            </>}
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
                readOnly
              />
              <small>Staybnb currently serves Minglanilla, Cebu only.</small>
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
            <label className="wide-field">
              Custom tags / additional features
              <input
                value={
                  Array.isArray(values.custom_tags)
                    ? values.custom_tags.join(", ")
                    : values.custom_tags || ""
                }
                onChange={(event) => set("custom_tags", event.target.value)}
                placeholder="e.g. Female only, Sub-meter, Near highway"
              />
              <small>
                Comma-separated. These extra tags are matched against seekers&apos;
                custom needs and shown on your listing.
              </small>
            </label>
            {(() => {
              const raw = Array.isArray(values.custom_tags)
                ? values.custom_tags.join(",")
                : values.custom_tags || "";
              const preview = raw
                .split(",")
                .map((tag) => tag.trim())
                .filter(Boolean)
                .slice(0, 20);
              return preview.length ? (
                <div className="wide-field tag-preview" aria-label="Custom tag preview">
                  {preview.map((tag) => (
                    <span className="tag-chip" key={tag}>
                      {tag}
                    </span>
                  ))}
                </div>
              ) : null;
            })()}
            <label className="wide-field">
              {property?.images?.find((photo) => photo.is_cover)?.url && (
                <span className="property-cover-preview">
                  <span className="field-label">Current cover photo</span>
                  <img src={property.images.find((photo) => photo.is_cover).url} alt={`${property.name} current cover`} />
                </span>
              )}
              Property cover photo
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp"
                onChange={(event) => {
                  selectPhotos(event.target.files);
                  event.target.value = "";
                }}
              />
              <small>{photos.length ? "1 cover photo selected" : `One JPG, PNG or WEBP file · up to ${MAX_IMAGE_SIZE_MB} MB.`}</small>
            </label>
            {photoError && (
              <p className="form-error wide-field" role="alert">
                {photoError}
              </p>
            )}
          </>
        )}
        {property?.images?.length > 0 && canEditDetails && (
          <div className="wide-field property-image-manager">
            <span className="field-label">Current photos</span>
            {property.images.map((photo) => (
              <article className="property-image-row" key={photo.id}>
                <img src={photo.url} alt={photo.caption || `${photo.category} photo`} />
                <label>
                  Category
                  <select
                    value={photo.category}
                    onChange={(event) => onPhotoUpdate?.({ image_id: photo.id, category: event.target.value }, "PATCH")}
                  >
                    {[
                      ["general", "General"], ["exterior", "Exterior"], ["room", "Room"],
                      ["bathroom", "Bathroom"], ["kitchen", "Kitchen"], ["facility", "Facility"],
                      ["common_area", "Common area"], ["other", "Other"],
                    ].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label>
                  Caption
                  <input
                    defaultValue={photo.caption}
                    maxLength="160"
                    onBlur={(event) => event.target.value !== photo.caption && onPhotoUpdate?.({ image_id: photo.id, caption: event.target.value }, "PATCH")}
                  />
                </label>
                <label>
                  Order
                  <input
                    type="number"
                    min="0"
                    defaultValue={photo.sort_order}
                    onBlur={(event) => Number(event.target.value) !== photo.sort_order && onPhotoUpdate?.({ image_id: photo.id, sort_order: event.target.value }, "PATCH")}
                  />
                </label>
                <div className="property-image-actions">
                  <button type="button" className="btn btn-line btn-sm" disabled={photo.is_cover} onClick={() => onPhotoUpdate?.({ image_id: photo.id, is_cover: true }, "PATCH")}>
                    {photo.is_cover ? "Cover photo" : "Make cover"}
                  </button>
                  <button type="button" className="btn btn-line btn-sm" onClick={() => window.confirm("Remove this photo?") && onPhotoUpdate?.({ image_id: photo.id }, "DELETE")}>
                    Remove
                  </button>
                </div>
              </article>
            ))}
          </div>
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
                onChange={(event) =>
                  updateCoordinate("lat", event.target.value)
                }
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
                onChange={(event) =>
                  updateCoordinate("lng", event.target.value)
                }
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
                setLocationError("");
                set("lat", lat.toFixed(6));
                set("lng", lng.toFixed(6));
              }}
              onClamp={(wasClamped) =>
                setLocationNotice(
                  wasClamped ? MINGLANILLA_CLAMP_MESSAGE : "",
                )
              }
              notice={locationNotice}
            />
            <small>
              Staybnb serves Minglanilla, Cebu only. The outlined area shows
              the service boundary; pins outside it snap back inside.
            </small>
          </div>
        )}
        {locationError && (
          <p className="form-error wide-field" role="alert">
            {locationError}
          </p>
        )}
        {property && canManage && (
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
      </div>
      <button className="btn btn-accent" disabled={saving}>
        {saving ? "Saving…" : "Save property"}
      </button>
    </form>
  );
}

export default PropertyEditor;
