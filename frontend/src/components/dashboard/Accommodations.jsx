import "./Accommodations.css";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import PropertyEditor from "../property/PropertyEditor.jsx";
import StaffAccess from "./StaffAccess.jsx";
import StatusBadge from "./StatusBadge.jsx";
import { api } from "../../services/api.js";
import { TYPES } from "../../utils/app.js";

const money = (value) => `₱${Number(value || 0).toLocaleString()}`;
const PHOTO_CATEGORIES = [
  ["general", "General"],
  ["exterior", "Exterior"],
  ["room", "Room"],
  ["bathroom", "Bathroom"],
  ["kitchen", "Kitchen"],
  ["facility", "Facility"],
  ["common_area", "Common area"],
  ["other", "Other"],
];
const ROOM_STATUSES = [
  ["available", "Available"],
  ["occupied", "Occupied"],
  ["maintenance", "Maintenance"],
];

function AmenityList({ value, emptyLabel }) {
  const items = String(value || "")
    .split(/\r?\n|,/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (!items.length) return <p className="empty">{emptyLabel}</p>;
  return (
    <ul className="acc-chip-list">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

function PropertyManager({
  property,
  user,
  panelTab,
  setPanelTab,
  roomEdit,
  setRoomEdit,
  onUpdateRoom,
  onAddRoom,
  onDeleteRoom,
  onPhotoUpdate,
  onUploadPhotos,
  onEditDetails,
  run,
  staffEmail,
  setStaffEmail,
  busy,
  onClose,
}) {
  const canDetails = Boolean(property.permissions?.details);
  const canManage = Boolean(property.permissions?.manage);
  const canLocation = Boolean(property.permissions?.location);
  const [photoCategory, setPhotoCategory] = useState("general");
  const [photoCaption, setPhotoCaption] = useState("");

  const saveRoom = async (event) => {
    event.preventDefault();
    const ok = await onUpdateRoom(property.id, roomEdit.id, {
      label: roomEdit.label,
      description: roomEdit.description,
      price: roomEdit.price,
      max_occupants: roomEdit.max_occupants,
      bedrooms: roomEdit.bedrooms,
      bathrooms: roomEdit.bathrooms,
    });
    if (ok) setRoomEdit(null);
  };

  const submitRoom = async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    const ok = await onAddRoom(property.id, values);
    if (ok) event.currentTarget.reset();
  };

  const submitPhotos = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    form.set("photo_category", photoCategory);
    form.set("photo_caption", photoCaption);
    const ok = await onUploadPhotos(property.id, form);
    if (ok) {
      event.currentTarget.reset();
      setPhotoCaption("");
      setPhotoCategory("general");
    }
  };

  return (
    <div className="acc-manager">
      <header className="acc-manager-head">
        <div>
          <span className="eyebrow">Managing property</span>
          <h2 className="h-sm" id="acc-manager-title">{property.name}</h2>
          <p className="muted">
            {property.address ? `${property.address}, ` : ""}
            {property.city} · {property.type === "House" ? "Entire house" : `${property.rooms} ${property.type === "Apartment" ? "units" : "rooms"}`} · {money(property.price)} / month
          </p>
        </div>
        <div className="acc-manager-head-actions">
          {canDetails || canLocation ? (
            <button type="button" className="btn btn-line btn-sm" onClick={onEditDetails}>
              Edit property
            </button>
          ) : null}
          <button
            type="button"
            className="dash-modal-close"
            onClick={onClose}
            aria-label="Close room management"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      </header>

      <div className="acc-manager-scroll">
        <div className="acc-tabs" role="tablist" aria-label="Property management">
        {[
          ["rooms", property.type === "House" ? "House listing" : `${property.type === "Apartment" ? "Units" : "Rooms"} (${property.rooms})`],
          ["photos", `Photos (${property.images?.length || 0})`],
          ["amenities", "Amenities & rules"],
          ...(canManage ? [["staff", "Staff access"]] : []),
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={panelTab === key}
            className={panelTab === key ? "is-active" : ""}
            onClick={() => setPanelTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {panelTab === "rooms" && (
        <div className="acc-panel-body">
          <div className="acc-room-list">
            {(property.room_list || []).length ? (
              property.room_list.map((room) => (
                <article className="acc-room" key={room.id}>
                  {roomEdit?.id === room.id ? (
                    <form className="acc-room-edit" onSubmit={saveRoom}>
                      <label>
                        {property.type === "Apartment" ? "Unit name/number" : "Room label"}
                        <input
                          value={roomEdit.label}
                          onChange={(event) =>
                            setRoomEdit((old) => ({ ...old, label: event.target.value }))
                          }
                          maxLength="40"
                          required
                        />
                      </label>
                      <label>Description<textarea value={roomEdit.description || ""} onChange={(event) => setRoomEdit((old) => ({ ...old, description: event.target.value }))} maxLength="1000" /></label>
                      <label>Maximum occupants<input type="number" min="1" max="30" value={roomEdit.max_occupants ?? 1} onChange={(event) => setRoomEdit((old) => ({ ...old, max_occupants: event.target.value }))} /></label>
                      {property.type === "Apartment" && <><label>Bedrooms<input type="number" min="0" value={roomEdit.bedrooms ?? 0} onChange={(event) => setRoomEdit((old) => ({ ...old, bedrooms: event.target.value }))} /></label><label>Bathrooms<input type="number" min="0" value={roomEdit.bathrooms ?? 0} onChange={(event) => setRoomEdit((old) => ({ ...old, bathrooms: event.target.value }))} /></label></>}
                      <label>
                        Monthly price
                        <input
                          type="number"
                          min="0"
                          value={roomEdit.price}
                          onChange={(event) =>
                            setRoomEdit((old) => ({ ...old, price: event.target.value }))
                          }
                        />
                      </label>
                      <div className="acc-room-edit-actions">
                        <button className="btn btn-sand btn-sm" disabled={busy}>
                          Save
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setRoomEdit(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="acc-room-main">
                        <strong>{room.label}</strong>
                        <small>{money(room.price)} / {property.type === "Dormitory" ? "person / month" : "month"}</small>
                        <small>Capacity: {room.occupied_slots} / {room.max_occupants} occupants · {room.slots_remaining} slots remaining</small>
                        {room.description && <small>{room.description}</small>}
                      </div>
                      <div className="acc-room-status">
                        <StatusBadge status={room.status} />
                        {canDetails && (
                          <select
                            value={room.status}
                            aria-label={`Availability for ${room.label}`}
                            disabled={busy}
                            onChange={(event) =>
                              onUpdateRoom(property.id, room.id, {
                                status: event.target.value,
                              })
                            }
                          >
                            {ROOM_STATUSES.map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      <div className="acc-room-actions">
                        {canDetails && (
                          <button
                            type="button"
                            className="btn btn-line btn-sm"
                            onClick={() =>
                              setRoomEdit({
                                id: room.id,
                                label: room.label,
                                description: room.description || "",
                                price: room.price,
                                max_occupants: room.max_occupants || 1,
                                bedrooms: room.bedrooms || 0,
                                bathrooms: room.bathrooms || 0,
                              })
                            }
                          >
                            Edit
                          </button>
                        )}
                        {canManage && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() =>
                              window.confirm(`Delete ${room.label}?`) &&
                              onDeleteRoom(property.id, room.id)
                            }
                          >
                            Remove
                          </button>
                        )}
                      </div>
                      {canDetails && (
                        <form
                          className="room-photo-upload acc-room-photo"
                          onSubmit={async (event) => {
                            event.preventDefault();
                            const form = new FormData(event.currentTarget);
                            form.set("room_id", room.id);
                            const ok = await run(
                              () =>
                                api(`/api/properties/${property.id}/images/`, {
                                  method: "POST",
                                  body: form,
                                }),
                              `Photos uploaded for ${room.label}.`,
                            );
                            if (ok) event.currentTarget.reset();
                          }}
                        >
                          <input
                            name="images"
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            multiple
                            required
                          />
                          <select name="category">
                            <option value="room">Room</option>
                            <option value="bathroom">Bathroom</option>
                            <option value="facility">Facility</option>
                          </select>
                          <input name="caption" placeholder="Image caption" />
                          <button className="btn btn-line btn-sm">Upload room photos</button>
                        </form>
                      )}
                    </>
                  )}
                </article>
              ))
            ) : (
              <p className="empty">No rooms have been added to this property yet.</p>
            )}
          </div>

          {canDetails && property.type !== "House" ? (
            <form className="acc-add-room" onSubmit={submitRoom}>
              <div className="acc-add-room-heading">
                <h3>{property.type === "Apartment" ? "Add an apartment unit" : "Add a room"}</h3>
                <p>
                  New rooms start as available. Approved occupants count toward the
                  maximum capacity, and the room becomes fully booked only when that
                  capacity is reached.
                </p>
              </div>
              <label>
                {property.type === "Apartment" ? "Unit name or number" : "Room name or number"}
                <input
                  name="label"
                  placeholder={property.type === "Apartment" ? "e.g. Unit 101" : "e.g. Room 7"}
                  maxLength="40"
                  required
                />
              </label>
              <label>
                Maximum occupants
                <input
                  name="max_occupants"
                  type="number"
                  min="1"
                  max="30"
                  step="1"
                  defaultValue={property.type === "Dormitory" ? "4" : "1"}
                  required
                />
                <small>
                  {property.type === "Dormitory"
                    ? "How many occupants can share this room."
                    : "One seeker per room by default."}
                </small>
              </label>
              <label>
                {property.type === "Dormitory" ? "Monthly price per occupant" : "Monthly price"}
                <input
                  name="price"
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  placeholder={`Default: ₱${Number(property.price || 0).toLocaleString()}`}
                />
                <small>Leave blank to use the property monthly rent.</small>
              </label>
              {property.type === "Apartment" && (
                <>
                  <label>
                    Bedrooms
                    <input name="bedrooms" type="number" min="0" max="100" step="1" defaultValue="0" />
                  </label>
                  <label>
                    Bathrooms
                    <input name="bathrooms" type="number" min="0" max="100" step="1" defaultValue="0" />
                  </label>
                </>
              )}
              <label className="wide-field">
                Description (optional)
                <textarea
                  name="description"
                  maxLength="1000"
                  rows="2"
                  placeholder="Size, furnishings, included utilities…"
                />
              </label>
              <button className="btn btn-sand" disabled={busy}>
                {property.type === "Apartment" ? "Add unit" : "Add room"}
              </button>
            </form>
          ) : property.type === "House" ? (
            <div className="acc-house-facts"><h3>Entire house listing</h3><p>{property.description || "No description provided."}</p><p>{property.bedrooms} bedrooms · {property.bathrooms} bathrooms · capacity {property.max_occupants} occupants</p><p>Availability is based on the house booking record. There are no separately bookable rooms.</p></div>
          ) : (
            <p className="muted acc-readonly-note">
              You can view this property's rooms but you do not have permission to change them.
            </p>
          )}
        </div>
      )}

      {panelTab === "photos" && (
        <div className="acc-panel-body">
          {canDetails ? (
            <form className="acc-photo-upload" onSubmit={submitPhotos}>
              <label className="acc-photo-files">
                Property photos
                <input
                  name="images"
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp"
                  multiple
                  required
                />
              </label>
              <label>
                Category
                <select
                  value={photoCategory}
                  onChange={(event) => setPhotoCategory(event.target.value)}
                >
                  {PHOTO_CATEGORIES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Caption
                <input
                  maxLength="160"
                  value={photoCaption}
                  onChange={(event) => setPhotoCaption(event.target.value)}
                  placeholder="Optional caption..."
                />
              </label>
              <button className="btn btn-accent" disabled={busy}>
                Upload photos
              </button>
              <small className="acc-photo-upload-help">
                JPG, PNG or WEBP. Each photo up to 4 MB.
              </small>
            </form>
          ) : (
            <p className="muted">You do not have permission to change this property's photos.</p>
          )}

          {(property.images || []).length ? (
            <div className="acc-photo-grid">
              {property.images.map((photo) => (
                <figure className="acc-photo" key={photo.id}>
                  <div className="acc-photo-media">
                    <span className="acc-photo-fallback" aria-hidden="true">
                      No preview
                    </span>
                    {photo.url ? (
                      <img
                        src={photo.url}
                        alt={photo.caption || `${photo.category} photo of ${property.name}`}
                        loading="lazy"
                        onError={(event) => event.currentTarget.classList.add("is-broken")}
                      />
                    ) : null}
                  </div>
                  <figcaption>
                    {photo.caption && <p>{photo.caption}</p>}
                    <div className="acc-photo-footer">
                      <div className="acc-photo-meta">
                        {photo.is_cover && <span className="acc-cover-tag">Cover</span>}
                        {canDetails ? (
                          <select
                            value={photo.category}
                            aria-label="Photo category"
                            onChange={(event) =>
                              onPhotoUpdate(
                                property.id,
                                { image_id: photo.id, category: event.target.value },
                                "PATCH",
                              )
                            }
                          >
                            {PHOTO_CATEGORIES.map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span>{photo.category}</span>
                        )}
                      </div>
                      {canDetails && (
                        <div className="acc-photo-actions">
                          {!photo.is_cover && (
                            <button
                              type="button"
                              className="btn btn-line btn-sm"
                              onClick={() =>
                                onPhotoUpdate(
                                  property.id,
                                  { image_id: photo.id, is_cover: true },
                                  "PATCH",
                                )
                              }
                            >
                              Make cover
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() =>
                              window.confirm("Remove this photo?") &&
                              onPhotoUpdate(property.id, { image_id: photo.id }, "DELETE")
                            }
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </div>
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <p className="empty">No property photos yet.</p>
          )}
        </div>
      )}

      {panelTab === "amenities" && (
        <div className="acc-panel-body acc-amenities">
          <div>
            <h3>Facilities & amenities</h3>
            <AmenityList
              value={property.facilities}
              emptyLabel="No facilities saved for this property yet."
            />
          </div>
          <div>
            <h3>House rules</h3>
            <AmenityList value={property.rules} emptyLabel="No house rules saved yet." />
          </div>
          {canDetails && (
            <button type="button" className="btn btn-line btn-sm" onClick={onEditDetails}>
              Edit amenities and rules
            </button>
          )}
        </div>
      )}

      {panelTab === "staff" && canManage && (
        <div className="acc-panel-body">
          <StaffAccess
            property={property}
            staffEmail={staffEmail}
            setStaffEmail={setStaffEmail}
            run={run}
          />
        </div>
      )}
      </div>
    </div>
  );
}

function Accommodations({
  user,
  dashboard,
  busy,
  owners,
  addSignal,
  staffEmail,
  setStaffEmail,
  run,
  onSaveProperty,
  onDeleteProperty,
  onPhotoUpdate,
  onUploadPhotos,
  onUpdateRoom,
  onAddRoom,
  onDeleteRoom,
}) {
  const properties = dashboard.accommodations || [];
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [availabilityFilter, setAvailabilityFilter] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [panelTab, setPanelTab] = useState("rooms");
  const [editor, setEditor] = useState(null);
  const [roomEdit, setRoomEdit] = useState(null);

  useEffect(() => {
    if (addSignal && user.role !== "staff") {
      setEditor("new");
    }
  }, [addSignal, user.role]);

  const types = useMemo(
    () => Array.from(new Set(properties.map((property) => property.type).filter(Boolean))),
    [properties],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return properties.filter((property) => {
      if (typeFilter && property.type !== typeFilter) return false;
      if (statusFilter && property.status !== statusFilter) return false;
      if (availabilityFilter === "available" && property.available < 1) return false;
      if (availabilityFilter === "full" && property.available > 0) return false;
      if (!needle) return true;
      return [
        property.name,
        property.type,
        property.city,
        property.address,
        property.description,
        property.owner_name,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle));
    });
  }, [availabilityFilter, properties, query, statusFilter, typeFilter]);

  const selected = properties.find((property) => property.id === selectedId) || null;
  const hasFilters = query || typeFilter || statusFilter || availabilityFilter;

  useEffect(() => {
    if (!selected) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKey = (event) => {
      if (event.key === "Escape" && !editor) {
        setSelectedId(null);
        setRoomEdit(null);
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKey);
    };
  }, [selected, editor]);

  const openPanel = (property, tab) => {
    setSelectedId(property.id);
    setPanelTab(tab);
    setRoomEdit(null);
  };

  const closeEditor = () => setEditor(null);

  return (
    <div className="dashboard-content acc">
      <div className="top acc-top">
        <div>
          <span className="eyebrow">Your portfolio</span>
          <h2 className="h-sm">
            {user.role === "staff" ? "Assigned properties" : "Accommodations"}
          </h2>
          <p className="muted">
            {properties.length} propert{properties.length === 1 ? "y" : "ies"} ·{" "}
            {properties.reduce((sum, property) => sum + property.rooms, 0)} rooms
          </p>
        </div>
        {user.role !== "staff" && (
          <button className="btn btn-accent" onClick={() => setEditor("new")}>
            + Add accommodation
          </button>
        )}
      </div>

      <section className="acc-toolbar" aria-label="Filter accommodations">
        <label className="acc-search">
          <span>Search</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Property name, type, location"
          />
        </label>
        <label>
          <span>Type</span>
          <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
            <option value="">All types</option>
            {types.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Status</span>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
        <label>
          <span>Availability</span>
          <select
            value={availabilityFilter}
            onChange={(event) => setAvailabilityFilter(event.target.value)}
          >
            <option value="">Any availability</option>
            <option value="available">Has available rooms</option>
            <option value="full">Fully occupied</option>
          </select>
        </label>
      </section>

      {selected && (
        <div
          className="dash-modal acc-manager-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="acc-manager-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedId(null);
              setRoomEdit(null);
            }
          }}
        >
          <article className="dash-modal-card dash-modal-card--wide acc-manager-card">
            <PropertyManager
              property={selected}
              user={user}
              panelTab={panelTab}
              setPanelTab={setPanelTab}
              roomEdit={roomEdit}
              setRoomEdit={setRoomEdit}
              onUpdateRoom={onUpdateRoom}
              onAddRoom={onAddRoom}
              onDeleteRoom={onDeleteRoom}
              onPhotoUpdate={onPhotoUpdate}
              onUploadPhotos={onUploadPhotos}
              onEditDetails={() => setEditor(selected)}
              run={run}
              staffEmail={staffEmail}
              setStaffEmail={setStaffEmail}
              busy={busy}
              onClose={() => {
                setSelectedId(null);
                setRoomEdit(null);
              }}
            />
          </article>
        </div>
      )}

      {filtered.length ? (
        <div className="acc-list">
          {filtered.map((property) => {
            const canEdit = property.permissions?.details || property.permissions?.location;
            const canDelete = property.permissions?.manage;
            const canRooms = property.permissions?.details || property.permissions?.manage;
            return (
              <article
                className={`acc-card${selectedId === property.id ? " is-selected" : ""}`}
                key={property.id}
              >
                <div className="acc-card-media">
                  {property.image ? (
                    <img
                      src={property.image}
                      alt={`${property.name} cover`}
                      loading="lazy"
                    />
                  ) : (
                    <div className="acc-card-placeholder" aria-hidden="true">
                      <span>{property.name.slice(0, 1).toUpperCase()}</span>
                      <small>No photo yet</small>
                    </div>
                  )}
                  <StatusBadge status={property.status} />
                </div>
                <div className="acc-card-body">
                  <span className="acc-card-type">{property.type}</span>
                  <h3>{property.name}</h3>
                  <p className="acc-card-location">
                    {property.address ? `${property.address}, ` : ""}
                    {property.city}
                  </p>
                  <div className="acc-card-price">
                    <strong>{money(property.price)}</strong>
                    <span>/ month</span>
                  </div>
                  <dl className="acc-card-stats">
                    <div>
                      <dt>Rooms</dt>
                      <dd>{property.rooms}</dd>
                    </div>
                    <div>
                      <dt>Available</dt>
                      <dd>{property.available}</dd>
                    </div>
                    <div>
                      <dt>Occupied</dt>
                      <dd>{property.occupied}</dd>
                    </div>
                  </dl>
                  <div className="acc-card-actions">
                    <Link className="btn btn-line btn-sm" to={`/properties/${property.id}`}>
                      View
                    </Link>
                    {canEdit && (
                      <button
                        type="button"
                        className="btn btn-line btn-sm"
                        onClick={() => setEditor(property)}
                      >
                        Edit
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sand btn-sm"
                      onClick={() => openPanel(property, "rooms")}
                    >
                      {property.type === "House" ? "Manage listing" : property.type === "Apartment" ? (canRooms ? "Manage units" : "View units") : (canRooms ? "Manage rooms" : "View rooms")}
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() =>
                          window.confirm(
                            `Delete ${property.name}? This also removes its rooms and photos.`,
                          ) && onDeleteProperty(property.id)
                        }
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <section className="panel acc-empty">
          <p className="empty">
            {properties.length
              ? "No accommodations match these filters."
              : user.role === "staff"
                ? "No properties have been assigned to you yet."
                : "No accommodations registered yet."}
          </p>
          {properties.length ? (
            <button
              type="button"
              className="btn btn-line btn-sm"
              onClick={() => {
                setQuery("");
                setTypeFilter("");
                setStatusFilter("");
                setAvailabilityFilter("");
              }}
            >
              Clear filters
            </button>
          ) : (
            user.role !== "staff" && (
              <button className="btn btn-accent btn-sm" onClick={() => setEditor("new")}>
                Add your first accommodation
              </button>
            )
          )}
        </section>
      )}

      {editor && (
        <div
          className="dash-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="property-editor-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeEditor();
          }}
        >
          <article className="dash-modal-card dash-modal-card--wide">
            <div id="property-editor-title">
              <PropertyEditor
                property={editor === "new" ? null : editor}
                types={TYPES}
                owners={owners}
                isAdmin={user.role === "admin"}
                onSave={async (form, id) => {
                  const ok = await onSaveProperty(form, id);
                  if (ok) closeEditor();
                }}
                onPhotoUpdate={
                  editor === "new"
                    ? undefined
                    : (payload, method) => onPhotoUpdate(editor.id, payload, method)
                }
                saving={busy}
                onCancel={closeEditor}
              />
            </div>
          </article>
        </div>
      )}
    </div>
  );
}

export default Accommodations;
