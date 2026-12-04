import "./ComparisonPage.css";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api.js";
import useComparison from "../hooks/useComparison.js";
import Notice from "../components/common/Notice.jsx";
import SiteFooter from "../components/layout/SiteFooter.jsx";
import { formatPrice } from "../utils/app.js";
import {
  BUDGET_FIELDS,
  EMPTY_ESTIMATE,
  clearEstimates,
  normalizeAmountInput,
  readBudget,
  readEstimates,
  removeEstimate,
  removeEstimates,
  summarizeBudget,
  writeBudget,
  writeEstimates,
} from "../utils/budget.js";

const NOT_SPECIFIED = "Not specified";

function splitLines(value) {
  return String(value || "")
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatRoomLabel(room) {
  const label = String(room?.label || "").trim();
  if (!label) return `Room ${room?.id ?? ""}`.trim();
  return /^\d+$/.test(label) ? `Room ${label}` : label;
}

function formatLocation(property) {
  return (
    [property.address, property.city].filter(Boolean).join(", ") || NOT_SPECIFIED
  );
}

function rateLabel(amount, propertyType) {
  if (!Number.isFinite(amount) || amount <= 0) return NOT_SPECIFIED;
  return `${formatPrice(amount)} / ${
    propertyType === "Dormitory" ? "person / month" : "month"
  }`;
}

function formatSignedPrice(value) {
  if (!Number.isFinite(value)) return NOT_SPECIFIED;
  return value < 0 ? `-${formatPrice(Math.abs(value))}` : formatPrice(value);
}

function displayValue(value) {
  if (Array.isArray(value)) {
    return value.length ? value.join("|") : NOT_SPECIFIED;
  }
  const text = String(value ?? "").trim();
  return text || NOT_SPECIFIED;
}

function comparableValue(value) {
  return displayValue(value).toLowerCase();
}

function buildRow(property, room, unit) {
  const monthlyPricing = (property.rental_pricing || []).filter(
    (row) => row.period === "monthly",
  );
  const roomPricing = room
    ? monthlyPricing.find((row) => Number(row.room_id) === Number(room.id))
    : null;
  const propertyPricing = monthlyPricing.find((row) => row.room_id == null);
  const pricing = room ? roomPricing : propertyPricing;
  const stayPricing = pricing || propertyPricing;
  const roomPrice = Number(room?.price);
  const pricingPrice = Number(pricing?.price);
  const propertyPrice = Number(property.price);
  const officialRent = room
    ? Number.isFinite(roomPrice) && roomPrice > 0
      ? roomPrice
      : Number.isFinite(pricingPrice) && pricingPrice > 0
        ? pricingPrice
        : 0
    : Number.isFinite(pricingPrice) && pricingPrice > 0
      ? pricingPrice
      : Number.isFinite(propertyPrice) && propertyPrice > 0
        ? propertyPrice
        : 0;
  const available = room
    ? property.status === "active" && room.status === "available"
    : property.status === "active" && Number(property.available) > 0;
  const availability = room
    ? room.status === "maintenance"
      ? "Under maintenance"
      : available
        ? "Available"
        : "Unavailable"
    : available
      ? "Available"
      : "Unavailable";
  const unitLabel = room ? formatRoomLabel(room) : "Entire house";
  const unitType = room
    ? property.type === "Apartment"
      ? "Apartment unit"
      : property.type === "Dormitory"
        ? "Dormitory room"
        : "Room"
    : property.type;
  const capacity = Number(room?.max_occupants ?? property.max_occupants);
  const bedrooms = Number(room?.bedrooms ?? property.bedrooms);
  const bathrooms = Number(room?.bathrooms ?? property.bathrooms);
  const minimumStay = Number(stayPricing?.minimum_duration);
  const amenities = splitLines(property.facilities);
  const rules = splitLines(property.rules);
  const roomDetails = String(room?.description || "").trim();

  return {
    key: unit.key,
    property,
    room,
    unit,
    image: room?.images?.[0]?.url || property.image || "",
    officialRent,
    rentLabel: rateLabel(officialRent, property.type),
    minimumStay:
      Number.isFinite(minimumStay) && minimumStay > 0
        ? `${minimumStay} ${minimumStay === 1 ? "month" : "months"}`
        : NOT_SPECIFIED,
    location: formatLocation(property),
    unitLabel,
    unitType,
    availability,
    available,
    capacityLabel:
      Number.isFinite(capacity) && capacity > 0
        ? `${capacity} ${capacity === 1 ? "occupant" : "occupants"}`
        : NOT_SPECIFIED,
    bedroomLabel:
      Number.isFinite(bedrooms) && bedrooms > 0
        ? String(bedrooms)
        : property.type === "Apartment" && room
          ? "Studio"
          : NOT_SPECIFIED,
    bathroomLabel:
      Number.isFinite(bathrooms) && bathrooms > 0
        ? String(bathrooms)
        : NOT_SPECIFIED,
    roomDetails: roomDetails || NOT_SPECIFIED,
    amenities: amenities.length ? amenities : NOT_SPECIFIED,
    roomAmenities: NOT_SPECIFIED,
    rules: rules.length ? rules : NOT_SPECIFIED,
    propertyType: property.type,
  };
}

function CellValue({ value }) {
  if (Array.isArray(value)) {
    if (!value.length) {
      return <span className="compare-missing">{NOT_SPECIFIED}</span>;
    }
    return (
      <ul className="compare-cell-list">
        {value.map((item, index) => (
          <li key={`${item}-${index}`}>{item}</li>
        ))}
      </ul>
    );
  }
  if (displayValue(value) === NOT_SPECIFIED) {
    return <span className="compare-missing">{NOT_SPECIFIED}</span>;
  }
  return value;
}

export default function ComparisonPage() {
  const { units, remove, removeMany, clear, limit } = useComparison();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [budgetInput, setBudgetInput] = useState(() => readBudget());
  const [estimates, setEstimates] = useState(() => readEstimates());

  useEffect(() => {
    const sync = () => {
      setBudgetInput(readBudget());
      setEstimates(readEstimates());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!units.length) {
        if (!cancelled) {
          setRows([]);
          setLoading(false);
          setLoadError("");
        }
        return;
      }
      setLoading(true);
      setLoadError("");
      const propertyIds = [...new Set(units.map((unit) => unit.propertyId))];
      const results = await Promise.allSettled(
        propertyIds.map((id) => api(`/api/properties/${id}/`)),
      );
      if (cancelled) return;
      const properties = new Map();
      const missing = new Set();
      let hadNetworkError = false;
      results.forEach((result, index) => {
        const id = propertyIds[index];
        if (result.status === "fulfilled") {
          properties.set(id, result.value.property);
        } else if (result.reason?.status === 404) {
          missing.add(id);
        } else {
          hadNetworkError = true;
        }
      });
      const dropped = [];
      const nextRows = [];
      for (const unit of units) {
        const property = properties.get(unit.propertyId);
        if (!property) {
          if (missing.has(unit.propertyId)) dropped.push(unit.key);
          continue;
        }
        if (unit.roomId == null) {
          if (property.type !== "House") {
            dropped.push(unit.key);
            continue;
          }
          nextRows.push(buildRow(property, null, unit));
          continue;
        }
        const room = (property.room_list || []).find(
          (item) => Number(item.id) === Number(unit.roomId),
        );
        if (!room) {
          dropped.push(unit.key);
          continue;
        }
        nextRows.push(buildRow(property, room, unit));
      }
      if (dropped.length) {
        removeEstimates(dropped);
        removeMany(dropped);
      }
      setRows(nextRows);
      setLoading(false);
      if (hadNetworkError) {
        setLoadError(
          "Some selected rooms could not be loaded. Check your connection and refresh the page.",
        );
      }
    };
    load().catch((error) => {
      if (!cancelled) {
        setLoadError(error.message);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [units, removeMany]);

  useEffect(() => {
    if (!rows.length) return;
    setEstimates((current) => {
      let changed = false;
      const next = { ...current };
      for (const row of rows) {
        if (next[row.key]) continue;
        next[row.key] = {
          ...EMPTY_ESTIMATE,
          rent: row.officialRent > 0 ? String(row.officialRent) : "",
        };
        changed = true;
      }
      if (!changed) return current;
      writeEstimates(next);
      return next;
    });
  }, [rows]);

  const sections = useMemo(
    () => [
      {
        title: "Property & unit",
        rows: [
          { label: "Property", get: (row) => row.property.name },
          { label: "Location", get: (row) => row.location },
          { label: "Property type", get: (row) => row.propertyType },
          { label: "Room / unit", get: (row) => row.unitLabel },
          { label: "Unit type", get: (row) => row.unitType },
          {
            label: "Availability",
            kind: "availability",
            get: (row) => row.availability,
          },
        ],
      },
      {
        title: "Rental costs & policies",
        rows: [
          { label: "Monthly rent", get: (row) => row.rentLabel },
          { label: "Minimum stay", get: (row) => row.minimumStay },
          { label: "Electricity", get: () => NOT_SPECIFIED },
          { label: "Water", get: () => NOT_SPECIFIED },
          { label: "Internet", get: () => NOT_SPECIFIED },
          { label: "Other charges", get: () => NOT_SPECIFIED },
          { label: "Required deposit", get: () => NOT_SPECIFIED },
          { label: "Advance payment", get: () => NOT_SPECIFIED },
          { label: "Rental policies", get: (row) => row.rules },
        ],
      },
      {
        title: "Space & amenities",
        rows: [
          { label: "Maximum occupancy", get: (row) => row.capacityLabel },
          { label: "Bedrooms", get: (row) => row.bedroomLabel },
          { label: "Bathrooms", get: (row) => row.bathroomLabel },
          { label: "Room details", get: (row) => row.roomDetails },
          { label: "Property amenities", get: (row) => row.amenities },
          {
            label: "Room-specific facilities",
            get: (row) => row.roomAmenities,
          },
        ],
      },
    ],
    [],
  );

  const updateBudget = (event) => {
    const next = normalizeAmountInput(event.target.value);
    setBudgetInput(next);
    writeBudget(next);
  };

  const updateEstimate = (key, field, raw) => {
    const value = normalizeAmountInput(raw);
    setEstimates((current) => {
      const next = {
        ...current,
        [key]: { ...(current[key] || EMPTY_ESTIMATE), [field]: value },
      };
      writeEstimates(next);
      return next;
    });
  };

  const resetEstimate = (row) => {
    const nextEstimate = {
      ...EMPTY_ESTIMATE,
      rent: row.officialRent > 0 ? String(row.officialRent) : "",
    };
    setEstimates((current) => {
      const next = { ...current, [row.key]: nextEstimate };
      writeEstimates(next);
      return next;
    });
  };

  const resetAll = () => {
    const next = {};
    for (const row of rows) {
      next[row.key] = {
        ...EMPTY_ESTIMATE,
        rent: row.officialRent > 0 ? String(row.officialRent) : "",
      };
    }
    setEstimates(next);
    writeEstimates(next);
  };

  const removeUnit = (key) => {
    removeEstimate(key);
    remove(key);
    setRows((current) => current.filter((row) => row.key !== key));
  };

  const clearAll = () => {
    clear();
    clearEstimates();
    setEstimates({});
    setRows([]);
  };

  return (
    <>
      <main className="compare-page">
        <div className="container compare-container">
          <header className="compare-head">
            <div>
              <span className="eyebrow">Compare</span>
              <h1>Compare rooms side by side</h1>
              <p>
                Review rent, capacity, amenities, and estimated monthly costs
                for up to four rooms. Rooms from the same property are compared
                independently.
              </p>
            </div>
            <div className="compare-head-actions">
              <span className="compare-count">
                {units.length} of {limit} selected
              </span>
              <Link className="btn btn-line btn-sm" to="/properties">
                Add more rooms
              </Link>
              {units.length > 0 && (
                <button
                  type="button"
                  className="btn btn-line btn-sm"
                  onClick={clearAll}
                >
                  Clear all
                </button>
              )}
            </div>
          </header>

          {loadError && <Notice error>{loadError}</Notice>}

          {!units.length ? (
            <section className="compare-empty">
              <span className="compare-empty-icon" aria-hidden="true">
                ⇄
              </span>
              <h2>No rooms selected</h2>
              <p>
                Open a property, choose its Prices or room details section, and
                use Compare on up to four rooms.
              </p>
              <Link className="btn btn-accent" to="/properties">
                Browse properties
              </Link>
            </section>
          ) : loading ? (
            <p className="empty compare-loading">Loading selected rooms…</p>
          ) : !rows.length ? (
            <section className="compare-empty">
              <h2>
                {loadError
                  ? "Selected rooms could not be loaded"
                  : "Selected rooms are no longer available"}
              </h2>
              <p>
                {loadError
                  ? "Check your connection and refresh the page. Your selections are still saved in this browser."
                  : "Deleted or inaccessible rooms were removed from your comparison."}
              </p>
              <Link className="btn btn-accent" to="/properties">
                Find another room
              </Link>
            </section>
          ) : (
            <>
              {rows.length < 2 && (
                <p className="compare-prompt">
                  Select at least two rooms to compare them side by side.
                </p>
              )}

              <div className="compare-table-wrap">
                <table
                  className="compare-table"
                  style={{ "--compare-cols": String(Math.max(rows.length, 2)) }}
                >
                  <thead>
                    <tr>
                      <th scope="col">Details</th>
                      {rows.map((row) => (
                        <th scope="col" key={row.key}>
                          <div className="compare-unit-head">
                            <div className="compare-unit-media">
                              {row.image ? (
                                <img src={row.image} alt="" />
                              ) : (
                                <span aria-hidden="true">⌂</span>
                              )}
                            </div>
                            <span className="compare-unit-eyebrow">
                              {row.propertyType}
                            </span>
                            <h3>{row.property.name}</h3>
                            <strong>{row.unitLabel}</strong>
                            <span className="compare-unit-rate">
                              {row.rentLabel}
                            </span>
                            <span
                              className={`compare-availability ${
                                row.available ? "is-available" : "is-unavailable"
                              }`}
                            >
                              {row.availability}
                            </span>
                            {!row.available && (
                              <small className="compare-unit-warning">
                                No longer available — remove it or keep it for
                                reference.
                              </small>
                            )}
                            <button
                              type="button"
                              className="compare-remove"
                              onClick={() => removeUnit(row.key)}
                            >
                              Remove
                            </button>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sections.map((section) => (
                      <FragmentRows
                        key={section.title}
                        section={section}
                        rows={rows}
                      />
                    ))}
                  </tbody>
                </table>
              </div>

              <section className="compare-budget" aria-labelledby="compare-budget-title">
                <div className="compare-budget-head">
                  <div>
                    <span className="eyebrow">Budget planning</span>
                    <h2 id="compare-budget-title">Estimate your monthly cost</h2>
                    <p>
                      Enter your own estimates. They stay in this browser and
                      never change the owner's listing.
                    </p>
                  </div>
                  <div className="compare-budget-controls">
                    <label className="compare-budget-field">
                      Your monthly budget (₱)
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        value={budgetInput}
                        onChange={updateBudget}
                        placeholder="e.g. 15000"
                      />
                    </label>
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      onClick={resetAll}
                    >
                      Reset all estimates
                    </button>
                  </div>
                </div>

                <p className="compare-budget-note">
                  Official charges that are not recorded in the listing are shown
                  as Not specified. Your estimates are planning tools only and do
                  not guarantee the actual cost of renting.
                </p>

                <div className="compare-budget-grid">
                  {rows.map((row) => {
                    const estimate = estimates[row.key] || EMPTY_ESTIMATE;
                    const summary = summarizeBudget(budgetInput, estimate);
                    const additionalFields = BUDGET_FIELDS.length - 1;
                    const additionalLabel =
                      summary.additionalMissing === additionalFields
                        ? "Not estimated"
                        : summary.additionalMissing
                          ? `${formatPrice(summary.additionalTotal)} + ${summary.additionalMissing} not estimated`
                          : formatPrice(summary.additionalTotal);
                    const totalLabel =
                      summary.missing === BUDGET_FIELDS.length
                        ? "Not estimated"
                        : formatPrice(summary.total);
                    return (
                      <article
                        className={`compare-budget-card is-${summary.state}`}
                        key={row.key}
                      >
                        <header>
                          <span>{row.property.name}</span>
                          <strong>{row.unitLabel}</strong>
                          <small>
                            Official rent: {row.rentLabel}
                          </small>
                        </header>
                        <div className="compare-budget-inputs">
                          {BUDGET_FIELDS.map((field) => (
                            <label key={field.key}>
                              <span>
                                {field.label}
                                {field.official && row.officialRent > 0 && (
                                  <small>
                                    Official {formatPrice(row.officialRent)}
                                  </small>
                                )}
                              </span>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                inputMode="decimal"
                                value={estimate[field.key] ?? ""}
                                onChange={(event) =>
                                  updateEstimate(
                                    row.key,
                                    field.key,
                                    event.target.value,
                                  )
                                }
                                placeholder={
                                  field.official && row.officialRent > 0
                                    ? `Official ${formatPrice(row.officialRent)}`
                                    : "Not estimated"
                                }
                              />
                            </label>
                          ))}
                        </div>
                        <dl className="compare-budget-summary">
                          <div>
                            <dt>Monthly rental price</dt>
                            <dd>
                              {row.officialRent > 0
                                ? formatPrice(row.officialRent)
                                : NOT_SPECIFIED}
                            </dd>
                          </div>
                          <div>
                            <dt>Estimated additional monthly expenses</dt>
                            <dd>{additionalLabel}</dd>
                          </div>
                          <div>
                            <dt>Total estimated monthly expenses</dt>
                            <dd>
                              <strong>{totalLabel}</strong>
                              {!summary.complete &&
                                summary.missing < BUDGET_FIELDS.length && (
                                  <small>
                                    Partial — {summary.missing} not estimated
                                  </small>
                                )}
                            </dd>
                          </div>
                          <div>
                            <dt>Tenant's monthly budget</dt>
                            <dd>
                              {summary.hasBudget
                                ? formatPrice(summary.budget)
                                : "Not entered"}
                            </dd>
                          </div>
                          <div>
                            <dt>Remaining budget</dt>
                            <dd>
                              {summary.hasBudget
                                ? formatSignedPrice(summary.remaining)
                                : "Enter a budget"}
                            </dd>
                          </div>
                          <div>
                            <dt>Budget usage</dt>
                            <dd>
                              {summary.usage == null
                                ? summary.hasBudget
                                  ? "Complete all estimates"
                                  : "Enter a budget"
                                : `${summary.usage.toFixed(1)}%`}
                            </dd>
                          </div>
                        </dl>
                        <div className="compare-budget-status">
                          <span
                            className={`compare-budget-badge is-${summary.state}`}
                          >
                            {summary.state === "within"
                              ? "Within budget"
                              : summary.state === "over"
                                ? "Over budget"
                                : summary.state === "partial"
                                  ? "Partial estimate"
                                  : "Budget not entered"}
                          </span>
                          <button
                            type="button"
                            className="btn btn-line btn-sm"
                            onClick={() => resetEstimate(row)}
                          >
                            Reset estimates
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            </>
          )}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

function FragmentRows({ section, rows }) {
  return (
    <>
      <tr className="compare-section-row">
        <th scope="colgroup" colSpan={rows.length + 1}>
          {section.title}
        </th>
      </tr>
      {section.rows.map((row) => {
        const differs =
          new Set(rows.map((item) => comparableValue(row.get(item)))).size > 1;
        return (
          <tr key={`${section.title}-${row.label}`}>
            <th scope="row">{row.label}</th>
            {rows.map((item) => {
              const value = row.get(item);
              return (
                <td
                  key={item.key}
                  className={`${differs ? "is-different" : ""}${
                    displayValue(value) === NOT_SPECIFIED ? " is-missing" : ""
                  }`}
                >
                  {row.kind === "availability" ? (
                    <span
                      className={`compare-availability ${
                        item.available ? "is-available" : "is-unavailable"
                      }`}
                    >
                      {value}
                    </span>
                  ) : (
                    <CellValue value={value} />
                  )}
                </td>
              );
            })}
          </tr>
        );
      })}
    </>
  );
}
