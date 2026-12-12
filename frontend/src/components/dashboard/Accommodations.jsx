import "./Accommodations.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import PropertyEditor from "../property/PropertyEditor.jsx";
import FileUpload from "../common/FileUpload.jsx";
import StaffAccess from "./StaffAccess.jsx";
import StatusBadge from "./StatusBadge.jsx";
import { TYPES } from "../../utils/app.js";
import {
  imageSizeErrorMessage,
  isImageWithinSizeLimit,
  MAX_IMAGE_SIZE_MB,
  oversizedImages,
} from "../../utils/images.js";
import { ROOM_TYPE_OPTIONS, roomTypeLabel, FLOOR_OPTIONS, CR_TYPE_OPTIONS, GENDER_POLICY_OPTIONS, ELECTRICITY_BILLING_OPTIONS, WATER_BILLING_OPTIONS, ROOM_INCLUSION_OPTIONS, floorLabel, crTypeLabel, genderPolicyLabel, electricityBillingLabel, waterBillingLabel } from "../../utils/rooms.js";

const money = (value) => `₱${Number(value || 0).toLocaleString()}`;
const listingStatusFor = (property) => property.listing_status || {
  status: property.listing_state === "temporarily_unlisted" ? "unlisted_removed" : "listed",
  label: property.listing_state === "temporarily_unlisted" ? "Unlisted / Removed" : "Listed",
  reason: "",
  history: [],
};
const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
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

const roomFieldLabel = (key) =>
  ({
    label: "Room name",
    name: "Room name",
    room_number: "Room number",
    room_name: "Room name",
    max_occupants: "Maximum occupants",
    price: "Monthly price",
    monthly_price: "Monthly price",
    room_type: "Room type",
    floor: "Floor / Level",
    cr_type: "Comfort Room / CR",
    gender_policy: "Gender preference",
    electricity_billing: "Electricity billing",
    water_billing: "Water billing",
    inclusions: "Room inclusions",
    bedrooms: "Bedrooms",
    bathrooms: "Bathrooms",
    description: "Description",
    status: "Status",
  })[key] || String(key || "").replaceAll("_", " ");

function validateAddRoomValues(values, propertyType) {
  const errors = {};
  const label = String(values.label || "").trim();
  if (!label) errors.label = "Enter a room or unit name.";

  for (const [field, message] of [
    ["room_type", "Select a room type or setup."],
    ["floor", "Select a floor level."],
    ["cr_type", "Select a comfort room setup."],
    ["electricity_billing", "Select an electricity billing option."],
    ["water_billing", "Select a water billing option."],
  ]) {
    const value = String(values[field] || "").trim().toLowerCase();
    if (!value || value === "not_specified") errors[field] = message;
  }

  const capacityText = String(values.max_occupants || "").trim();
  const capacity = Number(capacityText);
  if (!capacityText || !Number.isInteger(capacity) || capacity < 1 || capacity > 30) {
    errors.max_occupants = "Enter a whole number from 1 to 30.";
  }

  const priceText = String(values.price || "").trim();
  if (priceText) {
    const price = Number(priceText);
    if (!Number.isInteger(price) || price <= 0) {
      errors.price = "Enter a whole-number price greater than zero, or leave it blank to use the property rent.";
    }
  }

  if (propertyType === "Apartment") {
    for (const field of ["bedrooms", "bathrooms"]) {
      const value = Number(String(values[field] || "").trim());
      if (!Number.isInteger(value) || value < 0 || value > 100) {
        errors[field] = `${field[0].toUpperCase()}${field.slice(1)} must be a whole number from 0 to 100.`;
      }
    }
  }
  return errors;
}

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
  const [propertyUploads, setPropertyUploads] = useState([]);
  const [propertyUploadOpen, setPropertyUploadOpen] = useState(false);
  const [propertyUploadStatus, setPropertyUploadStatus] = useState(null);
  const [uploadTargetRoomId, setUploadTargetRoomId] = useState("");
  const [photoFilter, setPhotoFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [addRoomCapacity, setAddRoomCapacity] = useState(
    property.type === "Dormitory" ? "4" : "1",
  );
  const [addRoomErrors, setAddRoomErrors] = useState({});
  const [addRoomMessage, setAddRoomMessage] = useState("");
  const [addRoomInclusions, setAddRoomInclusions] = useState([]);
  const [roomEditErrors, setRoomEditErrors] = useState({});
  const [roomEditMessage, setRoomEditMessage] = useState("");
  const propertyUploadsRef = useRef([]);
  const propertyFileInputRef = useRef(null);
  const managerScrollRef = useRef(null);

  const rooms = useMemo(() => property.room_list || [], [property.room_list]);
  const selectedUploadRoom = useMemo(
    () => rooms.find((room) => String(room.id) === String(uploadTargetRoomId)) || null,
    [rooms, uploadTargetRoomId],
  );
  const effectiveUploadRoomId = selectedUploadRoom ? String(selectedUploadRoom.id) : "";
  const addRoomCapacityValue = Math.max(1, Number(addRoomCapacity) || 1);
  const priceMode = property.type === "Dormitory"
    ? "bed"
    : property.type === "Apartment"
      ? "unit"
      : "room";
  const priceLabel = priceMode === "bed"
    ? "Monthly price (per bed / occupant)"
    : priceMode === "unit"
      ? "Monthly price (per unit)"
      : "Monthly price (per room)";
  const priceRateNote = priceMode === "bed"
    ? "Rate applies per bedspace."
    : priceMode === "unit"
      ? "Rate applies to the entire unit."
      : addRoomCapacityValue > 1
        ? `Rate applies to the room, shared by up to ${addRoomCapacityValue} occupants.`
        : "Rate applies to the room.";
  const roomLabels = useMemo(
    () => Object.fromEntries(rooms.map((room) => [room.id, room.label])),
    [rooms],
  );
  const visiblePhotos = useMemo(() => {
    const images = property.images || [];
    return images.filter((photo) => {
      const matchesScope = photoFilter === "all"
        || (photoFilter === "property" && !photo.room_id)
        || photoFilter === `room-${photo.room_id}`;
      const matchesCategory = categoryFilter === "all" || photo.category === categoryFilter;
      return matchesScope && matchesCategory;
    });
  }, [categoryFilter, photoFilter, property.images]);

  useEffect(() => {
    propertyUploadsRef.current = propertyUploads;
  }, [propertyUploads]);

  useEffect(() => {
    setPropertyUploads((old) => {
      old.forEach((item) => URL.revokeObjectURL(item.preview));
      return [];
    });
    setPropertyUploadOpen(false);
    setPropertyUploadStatus(null);
    setUploadTargetRoomId("");
    setPhotoFilter("all");
    setCategoryFilter("all");
    setAddRoomCapacity(property.type === "Dormitory" ? "4" : "1");
    setAddRoomErrors({});
    setAddRoomMessage("");
    setAddRoomInclusions([]);
  }, [property.id, property.type]);

  useEffect(() => {
    if (managerScrollRef.current) managerScrollRef.current.scrollTop = 0;
  }, [panelTab, property.id]);

  useEffect(
    () => () => {
      propertyUploadsRef.current.forEach((item) => URL.revokeObjectURL(item.preview));
    },
    [],
  );

  const addPropertyFiles = (fileList) => {
    const files = Array.from(fileList || []);
    const images = files.filter((file) => ACCEPTED_IMAGE_TYPES.includes(file.type));
    const tooLarge = oversizedImages(images);
    const allowed = images.filter(isImageWithinSizeLimit);
    const defaultCategory = effectiveUploadRoomId ? "room" : "general";
    if (allowed.length) {
      setPropertyUploads((old) => [
        ...old,
        ...allowed.map((file, index) => ({
          id: `${file.name}-${file.size}-${file.lastModified}-${Date.now()}-${index}`,
          file,
          caption: "",
          category: defaultCategory,
          preview: URL.createObjectURL(file),
        })),
      ]);
    }
    const messages = [];
    if (tooLarge.length) messages.push(imageSizeErrorMessage(tooLarge));
    if (images.length < files.length) {
      messages.push("Choose JPG, PNG, or WEBP photos.");
    }
    setPropertyUploadStatus(
      messages.length ? { error: true, message: messages.join(" ") } : null,
    );
  };

  const handleUploadTargetChange = (nextRoomId) => {
    setUploadTargetRoomId(nextRoomId);
    const nextDefault = nextRoomId ? "room" : "general";
    const previousDefault = nextRoomId ? "general" : "room";
    setPropertyUploads((old) => old.map((item) => (
      item.category === previousDefault ? { ...item, category: nextDefault } : item
    )));
  };

  const updatePropertyFile = (fileId, patch) => {
    setPropertyUploads((old) => old.map((item) =>
      item.id === fileId ? { ...item, ...patch } : item,
    ));
  };

  const removePropertyFile = (fileId) => {
    setPropertyUploads((old) => {
      const target = old.find((item) => item.id === fileId);
      if (target) URL.revokeObjectURL(target.preview);
      return old.filter((item) => item.id !== fileId);
    });
  };

  const closePhotoUploadPanel = () => {
    propertyUploads.forEach((item) => URL.revokeObjectURL(item.preview));
    setPropertyUploads([]);
    if (propertyFileInputRef.current) propertyFileInputRef.current.value = "";
    setPropertyUploadStatus(null);
    setPropertyUploadOpen(false);
  };

  const toggleAddRoomInclusion = (label) =>
    setAddRoomInclusions((old) =>
      old.includes(label) ? old.filter((item) => item !== label) : [...old, label],
    );

  const toggleEditInclusion = (label) =>
    setRoomEdit((old) => {
      const list = old.inclusions || [];
      return {
        ...old,
        inclusions: list.includes(label)
          ? list.filter((item) => item !== label)
          : [...list, label],
      };
    });

  const saveRoom = async (event) => {
    event.preventDefault();
    setRoomEditErrors({});
    setRoomEditMessage("");
    const clientErrors = validateAddRoomValues(
      {
        label: roomEdit.label,
        max_occupants: roomEdit.max_occupants,
        price: roomEdit.price,
        room_type: roomEdit.room_type,
        floor: roomEdit.floor,
        cr_type: roomEdit.cr_type,
        electricity_billing: roomEdit.electricity_billing,
        water_billing: roomEdit.water_billing,
        bedrooms: roomEdit.bedrooms,
        bathrooms: roomEdit.bathrooms,
      },
      property.type,
    );
    if (Object.keys(clientErrors).length) {
      setRoomEditErrors(clientErrors);
      setRoomEditMessage("Please complete all required room fields.");
      const firstField = Object.keys(clientErrors)[0];
      const input = event.currentTarget.querySelector(`[name="${firstField}"]`);
      input?.focus();
      input?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const handleRoomEditError = (message, data) => {
      const fields = data?.fields || {};
      setRoomEditErrors(fields);
      setRoomEditMessage(message || "Please correct the highlighted fields.");
      const firstField = Object.keys(fields)[0];
      if (firstField) {
        const input = event.currentTarget.querySelector(`[name="${firstField}"]`);
        input?.focus();
        input?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    };
    const ok = await onUpdateRoom(property.id, roomEdit.id, {
      label: roomEdit.label,
      description: roomEdit.description,
      price: roomEdit.price,
      max_occupants: roomEdit.max_occupants,
      bedrooms: roomEdit.bedrooms,
      bathrooms: roomEdit.bathrooms,
      room_type: roomEdit.room_type || "",
      floor: roomEdit.floor || "",
      cr_type: roomEdit.cr_type || "",
      electricity_billing: roomEdit.electricity_billing || "",
      water_billing: roomEdit.water_billing || "",
      gender_policy: roomEdit.gender_policy || "",
      inclusions: roomEdit.inclusions || [],
    }, handleRoomEditError);
    if (ok) {
      setRoomEditErrors({});
      setRoomEditMessage("");
      setRoomEdit(null);
    }
  };

  const submitRoom = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    values.inclusions = addRoomInclusions;
    setAddRoomMessage("");
    const clientErrors = validateAddRoomValues(values, property.type);
    setAddRoomErrors(clientErrors);
    if (Object.keys(clientErrors).length) {
      setAddRoomMessage("Please correct the highlighted fields.");
      const firstInvalid = form.querySelector(`[name="${Object.keys(clientErrors)[0]}"]`);
      firstInvalid?.focus();
      firstInvalid?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const handleAddRoomError = (message, data) => {
      const fields = data?.fields || {};
      setAddRoomErrors(fields);
      setAddRoomMessage(message || "Please correct the highlighted fields.");
      const firstInvalid = form.querySelector(`[name="${Object.keys(fields)[0] || "label"}"]`);
      firstInvalid?.focus();
      firstInvalid?.scrollIntoView({ behavior: "smooth", block: "center" });
    };
    const ok = await onAddRoom(property.id, values, handleAddRoomError);
    if (ok) {
      form.reset();
      setAddRoomCapacity(property.type === "Dormitory" ? "4" : "1");
      setAddRoomErrors({});
      setAddRoomMessage("");
      setAddRoomInclusions([]);
    }
  };

  const submitPhotos = async (event) => {
    event.preventDefault();
    if (!propertyUploads.length) {
      setPropertyUploadStatus({ error: true, message: "Choose at least one photo first." });
      return;
    }
    const tooLarge = propertyUploads.filter((item) => !isImageWithinSizeLimit(item.file));
    if (tooLarge.length) {
      setPropertyUploadStatus({
        error: true,
        message: imageSizeErrorMessage(tooLarge.map((item) => item.file)),
      });
      return;
    }
    const form = new FormData();
    if (effectiveUploadRoomId) {
      form.set("room_id", effectiveUploadRoomId);
    }
    propertyUploads.forEach((item) => {
      form.append("images", item.file);
      form.append("captions", item.caption);
      form.append("categories", item.category);
    });
    const ok = await onUploadPhotos(property.id, form);
    if (ok) {
      const targetLabel = selectedUploadRoom?.label;
      propertyUploads.forEach((item) => URL.revokeObjectURL(item.preview));
      setPropertyUploads([]);
      if (propertyFileInputRef.current) propertyFileInputRef.current.value = "";
      setPropertyUploadOpen(false);
      if (photoFilter !== "all") {
        setPhotoFilter(effectiveUploadRoomId ? `room-${effectiveUploadRoomId}` : "property");
      }
      setPropertyUploadStatus({
        error: false,
        message: targetLabel
          ? `Photos uploaded to ${targetLabel}.`
          : "Property photos uploaded.",
      });
    } else {
      setPropertyUploadStatus({ error: true, message: "Photo upload failed. Review the dashboard message and try again." });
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

      <div className="acc-manager-scroll" ref={managerScrollRef}>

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
                          name="label"
                          value={roomEdit.label}
                          onChange={(event) =>
                            setRoomEdit((old) => ({ ...old, label: event.target.value }))
                          }
                          maxLength="40"
                          required
                        />
                      </label>
                      <label>
                        {property.type === "Apartment" ? "Unit type / setup" : "Room type / setup"}
                        <select
                          name="room_type"
                          aria-invalid={Boolean(roomEditErrors.room_type)}
                          value={roomEdit.room_type || ""}
                          onChange={(event) =>
                            setRoomEdit((old) => ({ ...old, room_type: event.target.value }))
                          }
                        >
                          <option value="" disabled>Select room type...</option>
                          {ROOM_TYPE_OPTIONS.map(([value, label]) => (
                            <option key={value} value={value}>{label}</option>
                          ))}
                        </select>
                        {roomEditErrors.room_type && <small className="acc-field-error" role="alert">{roomEditErrors.room_type}</small>}
                      </label>
                      <label>
                        Floor / Level
                        <select
                          name="floor"
                          aria-invalid={Boolean(roomEditErrors.floor)}
                          value={roomEdit.floor || ""}
                          onChange={(event) =>
                            setRoomEdit((old) => ({ ...old, floor: event.target.value }))
                          }
                        >
                          <option value="" disabled>Select floor level...</option>
                          {FLOOR_OPTIONS.filter(([value]) => value).map(([value, label]) => (
                            <option key={value} value={value}>{label}</option>
                          ))}
                        </select>
                        {roomEditErrors.floor && <small className="acc-field-error" role="alert">{roomEditErrors.floor}</small>}
                      </label>
                      <label>
                        Comfort Room / CR
                        <select
                          name="cr_type"
                          aria-invalid={Boolean(roomEditErrors.cr_type)}
                          value={roomEdit.cr_type || ""}
                          onChange={(event) =>
                            setRoomEdit((old) => ({ ...old, cr_type: event.target.value }))
                          }
                        >
                          <option value="" disabled>Select CR setup...</option>
                          {CR_TYPE_OPTIONS.filter(([value]) => value).map(([value, label]) => (
                            <option key={value} value={value}>{label}</option>
                          ))}
                        </select>
                        {roomEditErrors.cr_type && <small className="acc-field-error" role="alert">{roomEditErrors.cr_type}</small>}
                      </label>
                      <label>
                        Gender Preference
                        <select
                          name="gender_policy"
                          value={roomEdit.gender_policy || ""}
                          onChange={(event) =>
                            setRoomEdit((old) => ({ ...old, gender_policy: event.target.value }))
                          }
                        >
                          {GENDER_POLICY_OPTIONS.map(([value, label]) => (
                            <option key={value || "none"} value={value}>{label}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Electricity billing
                        <select
                          name="electricity_billing"
                          aria-invalid={Boolean(roomEditErrors.electricity_billing)}
                          value={roomEdit.electricity_billing || ""}
                          onChange={(event) =>
                            setRoomEdit((old) => ({ ...old, electricity_billing: event.target.value }))
                          }
                        >
                          {ELECTRICITY_BILLING_OPTIONS.map(([value, label]) => (
                            <option key={value || "electricity-placeholder"} value={value} disabled={!value}>{label}</option>
                          ))}
                        </select>
                        {roomEditErrors.electricity_billing && <small className="acc-field-error" role="alert">{roomEditErrors.electricity_billing}</small>}
                      </label>
                      <label>
                        Water billing
                        <select
                          name="water_billing"
                          aria-invalid={Boolean(roomEditErrors.water_billing)}
                          value={roomEdit.water_billing || ""}
                          onChange={(event) =>
                            setRoomEdit((old) => ({ ...old, water_billing: event.target.value }))
                          }
                        >
                          {WATER_BILLING_OPTIONS.map(([value, label]) => (
                            <option key={value || "water-placeholder"} value={value} disabled={!value}>{label}</option>
                          ))}
                        </select>
                        {roomEditErrors.water_billing && <small className="acc-field-error" role="alert">{roomEditErrors.water_billing}</small>}
                      </label>
                      <div className="acc-room-edit-wide">
                        <span className="field-label">Room inclusions</span>
                        <div className="acc-room-pills" role="group" aria-label="Room inclusions">
                          {ROOM_INCLUSION_OPTIONS.map((label) => {
                            const active = (roomEdit.inclusions || []).includes(label);
                            return (
                              <label key={label} className={`acc-room-pill${active ? " is-on" : ""}`}>
                                <input
                                  type="checkbox"
                                  checked={active}
                                  onChange={() => toggleEditInclusion(label)}
                                />
                                <span>{label}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                      <label className="acc-room-edit-wide">
                        Description (optional)
                        <textarea
                          name="description"
                          value={roomEdit.description || ""}
                          onChange={(event) =>
                            setRoomEdit((old) => ({ ...old, description: event.target.value }))
                          }
                          maxLength="1000"
                        />
                      </label>
                      <label>
                        Maximum occupants
                        <input
                          name="max_occupants"
                          type="number"
                          min="1"
                          max="30"
                          value={roomEdit.max_occupants ?? 1}
                          onChange={(event) =>
                            setRoomEdit((old) => ({ ...old, max_occupants: event.target.value }))
                          }
                        />
                      </label>
                      <label>
                        {priceLabel}
                        <input
                          name="price"
                          type="number"
                          min="0"
                          value={roomEdit.price}
                          onChange={(event) =>
                            setRoomEdit((old) => ({ ...old, price: event.target.value }))
                          }
                        />
                      </label>
                      {property.type === "Apartment" && (
                        <>
                          <label>
                            Bedrooms
                            <input
                              name="bedrooms"
                              type="number"
                              min="0"
                              value={roomEdit.bedrooms ?? 0}
                              onChange={(event) =>
                                setRoomEdit((old) => ({ ...old, bedrooms: event.target.value }))
                              }
                            />
                          </label>
                          <label>
                            Bathrooms
                            <input
                              name="bathrooms"
                              type="number"
                              min="0"
                              value={roomEdit.bathrooms ?? 0}
                              onChange={(event) =>
                                setRoomEdit((old) => ({ ...old, bathrooms: event.target.value }))
                              }
                            />
                          </label>
                        </>
                      )}
                      <div className="acc-room-edit-actions">
                        {(roomEditMessage || Object.keys(roomEditErrors).length > 0) && (
                          <div className="acc-room-error-summary acc-room-edit-error" role="alert">
                            <strong>{roomEditMessage || "Please correct the highlighted fields."}</strong>
                            {Object.entries(roomEditErrors).map(([field, message]) => (
                              <div key={field}><b>{roomFieldLabel(field)}:</b> {String(message)}</div>
                            ))}
                          </div>
                        )}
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
                        <small>
                          Capacity: {room.occupied_slots} / {room.max_occupants} occupants ·{" "}
                          {room.slots_remaining}{" "}
                          {Number(room.slots_remaining) === 1 ? "slot" : "slots"} remaining
                        </small>
                        {room.room_type && (
                          <small>Setup: {roomTypeLabel(room.room_type)}</small>
                        )}
                        {(room.floor || room.cr_type || room.gender_policy) && (
                          <small>
                            {[
                              floorLabel(room.floor),
                              crTypeLabel(room.cr_type),
                              genderPolicyLabel(room.gender_policy),
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                        )}
                        {(room.electricity_billing || room.water_billing) && (
                          <small>
                            {[electricityBillingLabel(room.electricity_billing), waterBillingLabel(room.water_billing)]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                        )}
                        {room.inclusions?.length > 0 && (
                          <small>Inclusions: {room.inclusions.join(" · ")}</small>
                        )}
                        {room.description && <small>{room.description}</small>}
                      </div>
                      <div className="acc-room-controls">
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
                              onClick={() => {
                                setRoomEditErrors({});
                                setRoomEditMessage("");
                                setRoomEdit({
                                  id: room.id,
                                  label: room.label,
                                  room_type: room.room_type || "",
                                  floor: room.floor || "",
                                  cr_type: room.cr_type || "",
                                  gender_policy: room.gender_policy || "",
                                  electricity_billing: room.electricity_billing || "",
                                  water_billing: room.water_billing || "",
                                  inclusions: [...(room.inclusions || [])],
                                  description: room.description || "",
                                  price: room.price,
                                  max_occupants: room.max_occupants || 1,
                                  bedrooms: room.bedrooms || 0,
                                  bathrooms: room.bathrooms || 0,
                                });
                              }}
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
                      </div>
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
                {Object.keys(addRoomErrors).length > 0 && (
                  <p className="acc-form-error" role="alert">
                    Please complete all required fields before adding this {property.type === "Apartment" ? "unit" : "room"}.
                  </p>
                )}
              </div>
              <label>
                {property.type === "Apartment" ? "Unit name or number" : "Room name or number"}
                <input
                  name="label"
                  placeholder={property.type === "Apartment" ? "e.g. Unit 101" : "e.g. Room 7"}
                  maxLength="40"
                  required
                  aria-invalid={Boolean(addRoomErrors.label)}
                />
                {addRoomErrors.label && <small className="acc-field-error" role="alert">{addRoomErrors.label}</small>}
              </label>
              <label>
                Maximum occupants
                <input
                  name="max_occupants"
                  type="number"
                  min="1"
                  max="30"
                  step="1"
                  value={addRoomCapacity}
                  onChange={(event) => setAddRoomCapacity(event.target.value)}
                  required
                  aria-invalid={Boolean(addRoomErrors.max_occupants)}
                />
                {addRoomErrors.max_occupants && <small className="acc-field-error" role="alert">{addRoomErrors.max_occupants}</small>}
                <small>
                  {property.type === "Dormitory"
                    ? "How many occupants can share this room."
                    : "One seeker per room by default."}
                </small>
              </label>
              <label>
                {priceLabel}
                <input
                  name="price"
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  placeholder={`₱${Number(property.price || 0).toLocaleString()}`}
                  aria-invalid={Boolean(addRoomErrors.price)}
                />
                {addRoomErrors.price && <small className="acc-field-error" role="alert">{addRoomErrors.price}</small>}
                <small>{priceRateNote}</small>
                <small>Leave blank to use the property monthly rent.</small>
              </label>
              <label>
                {property.type === "Apartment" ? "Unit type / setup" : "Room type / setup"}
                <select name="room_type" defaultValue="" aria-invalid={Boolean(addRoomErrors.room_type)}>
                  <option value="" disabled>Select room type...</option>
                  {ROOM_TYPE_OPTIONS.map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
                {addRoomErrors.room_type && <small className="acc-field-error" role="alert">{addRoomErrors.room_type}</small>}
                <small>Required. Shown on the room card seekers see.</small>
              </label>
              <label>
                Floor / Level
                <select name="floor" defaultValue="" aria-invalid={Boolean(addRoomErrors.floor)}>
                  <option value="" disabled>Select floor level...</option>
                  {FLOOR_OPTIONS.filter(([value]) => value).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
                {addRoomErrors.floor && <small className="acc-field-error" role="alert">{addRoomErrors.floor}</small>}
              </label>
              <label>
                Comfort Room / CR
                <select name="cr_type" defaultValue="" aria-invalid={Boolean(addRoomErrors.cr_type)}>
                  <option value="" disabled>Select CR setup...</option>
                  {CR_TYPE_OPTIONS.filter(([value]) => value).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
                {addRoomErrors.cr_type && <small className="acc-field-error" role="alert">{addRoomErrors.cr_type}</small>}
              </label>
              <label>
                Gender Preference
                <select name="gender_policy" defaultValue="">
                  {GENDER_POLICY_OPTIONS.map(([value, label]) => (
                    <option key={value || "none"} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <label>
                Electricity billing
                <select name="electricity_billing" defaultValue="" aria-invalid={Boolean(addRoomErrors.electricity_billing)}>
                  {ELECTRICITY_BILLING_OPTIONS.map(([value, label]) => (
                    <option key={value || "electricity-placeholder"} value={value} disabled={!value}>{label}</option>
                  ))}
                </select>
                {addRoomErrors.electricity_billing && <small className="acc-field-error" role="alert">{addRoomErrors.electricity_billing}</small>}
              </label>
              <label>
                Water billing
                <select name="water_billing" defaultValue="" aria-invalid={Boolean(addRoomErrors.water_billing)}>
                  {WATER_BILLING_OPTIONS.map(([value, label]) => (
                    <option key={value || "water-placeholder"} value={value} disabled={!value}>{label}</option>
                  ))}
                </select>
                {addRoomErrors.water_billing && <small className="acc-field-error" role="alert">{addRoomErrors.water_billing}</small>}
              </label>
              {property.type === "Apartment" && (
                <>
                  <label>
                    Bedrooms
                    <input name="bedrooms" type="number" min="1" max="100" step="1" defaultValue="1" aria-invalid={Boolean(addRoomErrors.bedrooms)} />
                    {addRoomErrors.bedrooms && <small className="acc-field-error" role="alert">{addRoomErrors.bedrooms}</small>}
                  </label>
                  <label>
                    Bathrooms
                    <input name="bathrooms" type="number" min="1" max="100" step="1" defaultValue="1" aria-invalid={Boolean(addRoomErrors.bathrooms)} />
                    {addRoomErrors.bathrooms && <small className="acc-field-error" role="alert">{addRoomErrors.bathrooms}</small>}
                  </label>
                </>
              )}
              <div className="wide-field">
                <span className="field-label">Room inclusions</span>
                <div className="acc-room-pills" role="group" aria-label="Room inclusions">
                  {ROOM_INCLUSION_OPTIONS.map((label) => {
                    const active = addRoomInclusions.includes(label);
                    return (
                      <label key={label} className={`acc-room-pill${active ? " is-on" : ""}`}>
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={() => toggleAddRoomInclusion(label)}
                        />
                        <span>{label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <label className="wide-field">
                Description (optional)
                <textarea
                  name="description"
                  maxLength="1000"
                  rows="2"
                  placeholder="Describe this specific room (e.g., 2nd floor, includes bedframe & cabinet, private CR, sub-metered electricity)..."
                />
              </label>
              {(addRoomMessage || Object.keys(addRoomErrors).length > 0) && (
                <div className="acc-room-error-summary wide-field" role="alert">
                  <strong>{addRoomMessage || "Please correct the highlighted fields."}</strong>
                  {Object.keys(addRoomErrors).length > 0 && (
                    <ul>
                      {Object.entries(addRoomErrors).map(([field, message]) => (
                        <li key={field}>
                          <b>{roomFieldLabel(field)}:</b> {String(message)}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <button className="btn btn-accent" disabled={busy}>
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
          <div className="acc-photo-toolbar">
            <div className="acc-photo-filters" role="group" aria-label="Filter photos by scope">
              {[
                ["all", "All"],
                ["property", "Property"],
                ...rooms.map((room) => [`room-${room.id}`, room.label]),
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={photoFilter === value ? "is-active" : ""}
                  aria-pressed={photoFilter === value}
                  onClick={() => setPhotoFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="acc-photo-toolbar-actions">
              <select
                className="acc-photo-category-filter"
                aria-label="Filter photos by category"
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
              >
                <option value="all">All categories</option>
                {PHOTO_CATEGORIES.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
              {canDetails && (
                <button
                  type="button"
                  className="btn btn-accent btn-sm acc-photo-upload-toggle"
                  aria-expanded={propertyUploadOpen}
                  onClick={() => {
                    if (propertyUploadOpen) {
                      closePhotoUploadPanel();
                      return;
                    }
                    if (photoFilter.startsWith("room-")) {
                      const filteredRoomId = photoFilter.slice(5);
                      if (rooms.some((room) => String(room.id) === filteredRoomId)) {
                        handleUploadTargetChange(filteredRoomId);
                      }
                    }
                    setPropertyUploadStatus(null);
                    setPropertyUploadOpen(true);
                  }}
                >
                  Upload photos
                </button>
              )}
            </div>
          </div>

          {canDetails && propertyUploadOpen && (
            <form className="acc-photo-upload-panel" onSubmit={submitPhotos}>
              <div className="acc-photo-upload-panel-head">
                <div>
                  <strong>
                    {selectedUploadRoom ? `Room photos · ${selectedUploadRoom.label}` : "Property photos"}
                  </strong>
                  <small>
                    {selectedUploadRoom
                      ? "These images will belong to the selected room. Each file starts in Room."
                      : "These images belong to the whole property. Each file starts in General."}
                  </small>
                </div>
                <span className="acc-photo-scope">
                  {selectedUploadRoom ? selectedUploadRoom.label : "Property"}
                </span>
              </div>
              <label className="acc-photo-target">
                Upload to
                <select
                  value={effectiveUploadRoomId}
                  aria-label="Assign uploaded photos to"
                  onChange={(event) => handleUploadTargetChange(event.target.value)}
                >
                  <option value="">Whole property (general)</option>
                  {rooms.map((room) => (
                    <option key={room.id} value={String(room.id)}>
                      {room.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="acc-photo-files">
                <span>Choose files</span>
                <FileUpload
                  id={`property-gallery-upload-${property.id}`}
                  label="Upload photos"
                  inputRef={propertyFileInputRef}
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={(event) => {
                    addPropertyFiles(event.target.files);
                    event.target.value = "";
                  }}
                  statusText={propertyUploads.length ? `${propertyUploads.length} photo${propertyUploads.length === 1 ? "" : "s"} selected` : "No photos selected"}
                  helper={`JPG, PNG or WEBP · up to ${MAX_IMAGE_SIZE_MB} MB per photo`}
                />
              </div>
              {propertyUploads.length > 0 && (
                <div className="acc-property-upload-list">
                  {propertyUploads.map((item) => (
                    <div className="acc-room-file" key={item.id}>
                      <div className="acc-room-file-preview">
                        <img src={item.preview} alt="" />
                      </div>
                      <div className="acc-room-file-body">
                        <span className="acc-room-file-name" title={item.file.name}>{item.file.name}</span>
                        <div className="acc-room-file-fields">
                          <input
                            value={item.caption}
                            maxLength="160"
                            placeholder="Caption (optional)"
                            aria-label={`Caption for ${item.file.name}`}
                            onChange={(event) => updatePropertyFile(item.id, { caption: event.target.value })}
                          />
                          <select
                            value={item.category}
                            aria-label={`Category for ${item.file.name}`}
                            onChange={(event) => updatePropertyFile(item.id, { category: event.target.value })}
                          >
                            {PHOTO_CATEGORIES.map(([value, label]) => (
                              <option key={value} value={value}>{label}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="acc-room-file-remove"
                        aria-label={`Remove ${item.file.name}`}
                        onClick={() => removePropertyFile(item.id)}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="acc-photo-upload-panel-footer">
                <small>JPG, PNG or WEBP · up to {MAX_IMAGE_SIZE_MB} MB per photo</small>
                <div className="acc-photo-upload-panel-actions">
                  <button
                    type="button"
                    className="btn btn-line btn-sm"
                    disabled={busy}
                    onClick={closePhotoUploadPanel}
                  >
                    Cancel
                  </button>
                  <button className="btn btn-accent btn-sm" disabled={busy || !propertyUploads.length}>
                    {busy ? "Uploading…" : "Upload photos"}
                  </button>
                </div>
              </div>
            </form>
          )}

          {propertyUploadStatus && (
            <p className={`acc-upload-status ${propertyUploadStatus.error ? "is-error" : "is-success"}`} role="status">
              {propertyUploadStatus.message}
            </p>
          )}
          {!canDetails && <p className="muted">You do not have permission to change this property's photos.</p>}

          {visiblePhotos.length ? (
            <div className="acc-photo-grid">
              {visiblePhotos.map((photo) => (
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
                    <p className={`acc-photo-caption${photo.caption ? "" : " is-empty"}`}>
                      {photo.caption || "No caption"}
                    </p>
                    <div className="acc-photo-footer">
                      <div className="acc-photo-meta">
                        <span className="acc-photo-scope">
                          {photo.room_id ? roomLabels[photo.room_id] || "Room" : "Property"}
                        </span>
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
          ) : (property.images || []).length ? (
            <p className="empty">No photos match this filter.</p>
          ) : (
            <p className="empty">No property photos yet.</p>
          )}
        </div>
      )}

      {panelTab === "amenities" && (
        <div className="acc-panel-body acc-amenities">
          <div>
            <h3>Amenities</h3>
            <AmenityList
              value={property.facilities}
              emptyLabel="No amenities saved for this property yet."
            />
          </div>
          <div>
            <h3>Rules &amp; policy</h3>
            <AmenityList value={property.rules} emptyLabel="No rules saved yet." />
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
  onSubmitPropertyRequest,
  propertyRequests = { removals: [], reactivations: [] },
  onToggleFeatured,
  onModerateProperty,
  onPhotoUpdate,
  onUploadPhotos,
  onUpdateRoom,
  onAddRoom,
  onDeleteRoom,
  filter = "",
}) {
  const properties = dashboard.accommodations || [];
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [availabilityFilter, setAvailabilityFilter] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [openActionMenuId, setOpenActionMenuId] = useState(null);
  const [failedCoverImages, setFailedCoverImages] = useState({});
  const [panelTab, setPanelTab] = useState("rooms");
  const [editor, setEditor] = useState(null);
  const [roomEdit, setRoomEdit] = useState(null);

  useEffect(() => {
    setStatusFilter(filter === "pending" ? "pending" : "");
  }, [filter]);

  useEffect(() => {
    if (addSignal && user.role === "owner") {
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
      if (statusFilter === "featured" && !property.featured) return false;
      const lifecycleFilter = ["removal_requested", "unlisted_removed", "pending_review", "listed"].includes(statusFilter);
      if (lifecycleFilter) {
        if (listingStatusFor(property).status !== statusFilter) return false;
      }
      if (["pending", "approved", "unpublished", "rejected"].includes(statusFilter)) {
        if (property.approval_status !== statusFilter) return false;
      } else if (statusFilter && statusFilter !== "featured" && !lifecycleFilter && property.status !== statusFilter) {
        return false;
      }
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
  const featuredCount = properties.filter(
    (property) => property.approval_status === "approved" && property.featured,
  ).length;
  const hasFilters = query || typeFilter || statusFilter || availabilityFilter;

  useEffect(() => {
    if (openActionMenuId == null) return undefined;
    const closeMenu = (event) => {
      if (event.type === "keydown" && event.key === "Escape") {
        setOpenActionMenuId(null);
      } else if (event.type === "pointerdown" && !event.target.closest?.(".acc-card-menu")) {
        setOpenActionMenuId(null);
      }
    };
    document.addEventListener("pointerdown", closeMenu);
    document.addEventListener("keydown", closeMenu);
    return () => {
      document.removeEventListener("pointerdown", closeMenu);
      document.removeEventListener("keydown", closeMenu);
    };
  }, [openActionMenuId]);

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

  const requestModeration = (property, approvalStatus) => {
    let rejectionReason = "";
    if (approvalStatus === "rejected") {
      const enteredReason = window.prompt(
        `Optional note for ${property.name}'s owner:`,
        property.rejection_reason || "",
      );
      if (enteredReason === null) return;
      rejectionReason = enteredReason;
    }
    const action =
      approvalStatus === "approved"
        ? "approve"
        : approvalStatus === "unpublish"
          ? "unpublish"
          : "reject";
    if (!window.confirm(`${action[0].toUpperCase()}${action.slice(1)} ${property.name}?`)) {
      return;
    }
    onModerateProperty(property.id, approvalStatus, rejectionReason);
  };

  const requestPropertyChange = async (property, kind) => {
    setOpenActionMenuId(null);
    if (!onSubmitPropertyRequest) return;
    if (kind === "removal") {
      const explanation = window.prompt(
        `Why should ${property.name} be temporarily unlisted?`,
        "",
      );
      if (explanation === null) return;
      await onSubmitPropertyRequest("removal", property.id, {
        reason: "other",
        explanation: explanation.trim() || "Owner requested temporary unlisting.",
      });
      return;
    }
    const note = window.prompt(
      `Add a note for reactivating ${property.name}:`,
      "",
    );
    if (note === null) return;
    await onSubmitPropertyRequest("reactivation", property.id, {
      note: note.trim() || "Please review this listing for reactivation.",
    });
  };

  const requestFor = (property, kind) =>
    (propertyRequests?.[kind === "removal" ? "removals" : "reactivations"] || []).find(
      (item) => item.accommodation_id === property.id && item.status === "pending",
    );

  return (
    <div className="dashboard-content acc">
      <div className="top acc-top">
        <div>
          <span className="eyebrow">
            {user.role === "admin" ? "Minglanilla directory" : "Your portfolio"}
          </span>
          <h2 className="h-sm">
            {user.role === "admin"
              ? "Review listings"
              : user.role === "staff"
                ? "Assigned properties"
                : "Accommodations"}
          </h2>
          <p className="muted">
            {properties.length} propert{properties.length === 1 ? "y" : "ies"} ·{" "}
            {properties.reduce((sum, property) => sum + property.rooms, 0)} rooms
          </p>
        </div>
        {user.role === "owner" && (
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
            <option value="pending">Pending review</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            {user.role === "admin" && (
              <>
                <option value="unpublished">Unpublished</option>
                <option value="removal_requested">Removal Requested</option>
                <option value="unlisted_removed">Unlisted / Removed</option>
                <option value="pending_review">Re-list Pending Review</option>
                <option value="listed">Listed</option>
                <option value="featured">Featured</option>
              </>
            )}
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

      {selected && user.role !== "admin" && (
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
            const canEdit = user.role !== "admin" && (
              property.permissions?.details || property.permissions?.location
            );
            const canRooms = property.permissions?.details || property.permissions?.manage;
            const pendingRemoval = requestFor(property, "removal");
            const pendingReactivation = requestFor(property, "reactivation");
            const listingStatus = listingStatusFor(property);
            return (
              <article
                className={`acc-card${selectedId === property.id ? " is-selected" : ""}`}
                key={property.id}
              >
                <div className="acc-card-media">
                  {property.image && failedCoverImages[property.id] !== property.image ? (
                    <img
                      src={property.image}
                      alt={`${property.name} cover`}
                      loading="lazy"
                      onError={(event) => {
                        event.currentTarget.style.display = "none";
                        setFailedCoverImages((current) => ({
                          ...current,
                          [property.id]: property.image,
                        }));
                      }}
                    />
                  ) : (
                    <div className="acc-card-placeholder acc-card-placeholder--unavailable" aria-label={`${property.name} cover photo unavailable`}>
                      <span>{property.name.slice(0, 1).toUpperCase()}</span>
                      <small>{property.image ? "Photo unavailable" : "No photo yet"}</small>
                    </div>
                  )}
                  <div className="acc-card-badges">
                    <StatusBadge status={property.status} />
                    <StatusBadge
                      status={property.approval_status}
                      label={
                        property.approval_status === "pending"
                          ? "Pending review"
                          : undefined
                      }
                    />
                    <StatusBadge status={listingStatus.status} label={listingStatus.label} />
                    {property.featured && <span className="status-badge status-featured">Featured</span>}
                  </div>
                  {(canEdit || user.role === "owner" || user.role === "admin") && (
                    <div className="acc-card-menu">
                      <button
                        type="button"
                        className="acc-card-menu-trigger"
                        aria-label={`More options for ${property.name}`}
                        aria-haspopup="menu"
                        aria-expanded={openActionMenuId === property.id}
                        onClick={() => setOpenActionMenuId((current) =>
                          current === property.id ? null : property.id,
                        )}
                      >
                        ⋯
                      </button>
                      {openActionMenuId === property.id && (
                        <div className="acc-card-menu-list" role="menu" aria-label={`${property.name} actions`}>
                          {user.role === "admin" && property.approval_status === "approved" && (
                            <button type="button" role="menuitem" onClick={() => {
                              setOpenActionMenuId(null);
                              onToggleFeatured(property.id, !property.featured);
                            }}>
                              {property.featured ? "Remove from featured" : "Feature property"}
                            </button>
                          )}
                          {user.role === "owner" && property.listing_state === "listed" && (
                            <button
                              type="button"
                              role="menuitem"
                              disabled={Boolean(pendingRemoval)}
                              onClick={() => requestPropertyChange(property, "removal")}
                            >
                              {pendingRemoval ? "Removal request pending" : "Request property removal"}
                            </button>
                          )}
                          {user.role === "owner" && property.listing_state === "temporarily_unlisted" && (
                            <button
                              type="button"
                              role="menuitem"
                              disabled={Boolean(pendingReactivation)}
                              onClick={() => requestPropertyChange(property, "reactivation")}
                            >
                              {pendingReactivation ? "Re-list request pending" : "Request re-list"}
                            </button>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenActionMenuId(null);
                                setEditor(property);
                              }}
                            >
                              Edit property
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div className="acc-card-body">
                  <span className="acc-card-type">{property.type}</span>
                  <h3>{property.name}</h3>
                  <p className="acc-card-location">
                    {property.address ? `${property.address}, ` : ""}
                    {property.city}
                  </p>
                  {listingStatus.status !== "listed" && (
                    <p className="acc-listing-status-note">
                      <strong>{listingStatus.label}.</strong>{" "}
                      {listingStatus.reason || (
                        listingStatus.status === "pending_review"
                          ? "An Admin must approve this re-list request before it is public."
                          : "This property remains in your records and is not publicly listed."
                      )}
                      {listingStatus.history?.length > 0 && (
                        <small>
                          History: {listingStatus.history
                            .map((entry) => `${entry.kind} ${entry.status}`)
                            .join(" · ")}
                        </small>
                      )}
                    </p>
                  )}
                  {user.role === "owner" &&
                    property.approval_status === "rejected" &&
                    property.rejection_reason && (
                      <p className="acc-rejection-reason">
                        <strong>Review note:</strong> {property.rejection_reason}
                      </p>
                    )}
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
                    {user.role === "admin" ? (
                      property.approval_status === "pending" ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-accent btn-sm"
                            disabled={busy}
                            onClick={() => requestModeration(property, "approved")}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="btn btn-line btn-sm"
                            disabled={busy}
                            onClick={() => requestModeration(property, "rejected")}
                          >
                            Reject
                          </button>
                          <Link
                            className="btn btn-line btn-sm acc-preview-wide"
                            to={`/properties/${property.id}?from=${user.role}`}
                          >
                            Preview
                          </Link>
                        </>
                      ) : property.approval_status === "approved" ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={() => requestModeration(property, "unpublish")}
                          >
                            Unpublish
                          </button>
                          <Link
                            className="btn btn-line btn-sm"
                            to={`/properties/${property.id}?from=${user.role}`}
                          >
                            Preview
                          </Link>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn btn-accent btn-sm"
                            disabled={busy}
                            onClick={() => requestModeration(property, "approved")}
                          >
                            Re-approve
                          </button>
                          <Link
                            className="btn btn-line btn-sm"
                            to={`/properties/${property.id}?from=${user.role}`}
                          >
                            Preview
                          </Link>
                        </>
                      )
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn-dark btn-sm"
                          onClick={() => openPanel(property, "rooms")}
                        >
                          {property.type === "House" ? (canRooms ? "Manage listing" : "View listing") : property.type === "Apartment" ? (canRooms ? "Manage units" : "View units") : (canRooms ? "Manage rooms" : "View rooms")}
                        </button>
                        <Link className="btn btn-line btn-sm" to={`/properties/${property.id}?from=${user.role}`}>
                          Preview
                        </Link>
                      </>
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
            user.role === "owner" && (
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
                onSave={(form, id, onError) => onSaveProperty(form, id, onError)}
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
