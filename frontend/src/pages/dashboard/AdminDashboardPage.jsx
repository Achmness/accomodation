import "./AdminDashboardPage.css";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import LocationMap from "../../components/maps/LocationMap.jsx";
import Users from "../../components/dashboard/Users.jsx";
import System from "../../components/dashboard/System.jsx";
import AdminReviewPanel from "../../components/dashboard/AdminReviewPanel.jsx";
import Verifications from "../../components/dashboard/Verifications.jsx";
import DashboardContent from "./DashboardContent.jsx";
import DashboardLayout from "./DashboardLayout.jsx";
import { DASHBOARD_TABS } from "../../utils/dashboardNavigation.js";
import {
  isInsideMinglanilla,
  MINGLANILLA_CENTER,
} from "../../utils/location.js";
import { formatPrice } from "../../utils/app.js";

function hasCoordinates(property) {
  return (
    property.lat != null &&
    property.lng != null &&
    Number.isFinite(Number(property.lat)) &&
    Number.isFinite(Number(property.lng))
  );
}

function propertyLocation(property) {
  return (
    [property.address, property.city].filter(Boolean).join(", ") ||
    "Location not listed"
  );
}

function propertyStatus(property) {
  if (property.status !== "active") return "inactive";
  return Number(property.available ?? 1) > 0 ? "active" : "unavailable";
}

function AtlasPreviewCard({ property, onClose }) {
  const status = property.status === "active" ? "active" : "inactive";
  const coverImage =
    property.images?.find((image) => image.is_cover && !image.room_id)?.url
    || property.images?.find((image) => !image.room_id)?.url
    || property.images?.[0]?.url
    || property.image;
  const rateLabel = Number(property.price) > 0
    ? `From ${formatPrice(property.price)} / month`
    : "Contact owner";

  return (
    <article
      className="atlas-preview-card"
      aria-label={`${property.name} location summary`}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      <div className="atlas-preview-media">
        {coverImage ? (
          <img src={coverImage} alt="" />
        ) : (
          <span aria-hidden="true">⌂</span>
        )}
      </div>
      <div className="atlas-preview-body">
        <div className="atlas-preview-topline">
          <span className="atlas-preview-eyebrow">
            {[property.type, property.city || "Minglanilla"]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <button
            type="button"
            className="atlas-preview-close"
            onClick={onClose}
            aria-label="Close property preview"
          >
            ×
          </button>
        </div>
        <h3 className="atlas-preview-title">{property.name}</h3>
        <span className="atlas-preview-owner">
          {property.owner_name || "Owner not listed"}
        </span>
        <div className="atlas-preview-meta">
          <span className={`atlas-preview-status atlas-preview-status--${status}`}>
            {status === "active" ? "Active" : "Inactive"}
          </span>
          <strong>{rateLabel}</strong>
        </div>
        <Link
          className="btn btn-accent btn-sm"
          to={`/properties/${property.id}?from=admin`}
        >
          Preview
        </Link>
      </div>
    </article>
  );
}

export default function AdminDashboardPage({
  tab,
  dashboard,
  users,
  verifications,
  ownerApplications,
  propertyRequests,
  system,
  layoutProps,
  contentProps,
  onChangeUser,
  onLoadSystem,
}) {
  const properties = dashboard.accommodations || [];
  const serviceAreaProperties = properties.filter(
    (property) =>
      hasCoordinates(property) &&
      isInsideMinglanilla(property.lat, property.lng),
  );
  const currentUser = layoutProps.user;
  const [createOpen, setCreateOpen] = useState(false);
  const [atlasFilter, setAtlasFilter] = useState("all");
  const [atlasSearch, setAtlasSearch] = useState("");
  const [selectedPropertyId, setSelectedPropertyId] = useState(null);
  const mapRef = useRef(null);

  useEffect(() => {
    setCreateOpen(false);
  }, [tab]);

  const filteredProperties = serviceAreaProperties.filter((property) => {
    const matchesFilter =
      atlasFilter === "all" ||
      (atlasFilter === "active" && property.status === "active") ||
      (atlasFilter === "inactive" && property.status !== "active");
    const searchText = [
      property.name,
      property.type,
      property.address,
      property.city,
      property.owner_name,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return matchesFilter && searchText.includes(atlasSearch.trim().toLowerCase());
  });
  const selectedProperty =
    filteredProperties.find((property) => property.id === selectedPropertyId) ||
    null;
  const previewCard = selectedProperty ? (
    <AtlasPreviewCard
      property={selectedProperty}
      onClose={() => setSelectedPropertyId(null)}
    />
  ) : null;

  const locateProperty = (property) => {
    setSelectedPropertyId(property.id);
    if (!hasCoordinates(property) || !mapRef.current) return;
    const map = mapRef.current;
    map.flyTo(
      [Number(property.lat), Number(property.lng)],
      Math.max(map.getZoom(), 15),
      { duration: 0.6 },
    );
  };

  const headerActions =
    tab === "Users & Accounts" ? (
      <button
        type="button"
        className="btn user-create-trigger"
        onClick={() => setCreateOpen(true)}
      >
        + Create account
      </button>
    ) : null;

  return (
    <DashboardLayout
      {...layoutProps}
      tabs={DASHBOARD_TABS.admin}
      eyebrow="Admin dashboard"
      heading={tab}
      subtitle={
        tab === "Overview"
          ? "Governance of accounts, owner listings, and Minglanilla locations."
          : ""
      }
      actions={headerActions}
    >
      <DashboardContent {...contentProps} />

      {tab === "Verifications" && (
        <Verifications
          verifications={verifications}
          ownerApplications={ownerApplications}
          busy={contentProps.busy}
          onReviewIdentity={contentProps.onReviewIdentity}
          onReviewOwnerApplication={contentProps.onReviewOwnerApplication}
        />
      )}

      {tab === "Location Atlas" && (
        <section className="panel atlas-panel">
          <div className="atlas-header">
            <p className="muted atlas-subtitle">
              {serviceAreaProperties.length} registered properties in Minglanilla
            </p>
            <div className="atlas-controls">
              <div
                className="atlas-filter-pills"
                role="group"
                aria-label="Filter properties by status"
              >
                {[
                  ["all", "All"],
                  ["active", "Active"],
                  ["inactive", "Inactive"],
                ].map(([value, label]) => (
                  <button
                    type="button"
                    key={value}
                    className={
                      atlasFilter === value ? "is-selected" : undefined
                    }
                    aria-pressed={atlasFilter === value}
                    onClick={() => setAtlasFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <input
                className="atlas-search"
                type="search"
                value={atlasSearch}
                onChange={(event) => setAtlasSearch(event.target.value)}
                placeholder="Search properties"
                aria-label="Search properties, owners, or locations"
              />
            </div>
          </div>
          <LocationMap
            points={filteredProperties}
            className="map-frame atlas-map"
            center={MINGLANILLA_CENTER}
            zoom={13}
            zoomControlPosition="bottomright"
            highlightedId={selectedPropertyId}
            preview={
              selectedProperty
                ? { ...selectedProperty, card: previewCard }
                : null
            }
            previewOpen={Boolean(selectedProperty)}
            onMarkerClick={(property) =>
              setSelectedPropertyId(property.id)
            }
            showAllPoints
            adminStatusPins
            showServiceBoundary
            mapRef={mapRef}
          />
          <ul className="atlas-list" aria-label="Registered properties">
            {filteredProperties.map((property) => {
              const status = propertyStatus(property);
              return (
                <li className="atlas-row" key={property.id}>
                  <div className="atlas-row-info">
                    <strong>{property.name}</strong>
                    <small>{propertyLocation(property)}</small>
                    <small>Owner · {property.owner_name || "Not listed"}</small>
                  </div>
                  <div className="atlas-row-badges">
                    <span className={`atlas-status atlas-status--${status}`}>
                      {status === "active"
                        ? "Active"
                        : status === "unavailable"
                          ? "Unavailable"
                          : "Inactive"}
                    </span>
                  </div>
                  <div className="atlas-row-actions">
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      onClick={() => locateProperty(property)}
                      disabled={!hasCoordinates(property)}
                      aria-label={`Locate ${property.name} on map`}
                      title={
                        hasCoordinates(property)
                          ? undefined
                          : "This property has no map pin."
                      }
                    >
                      Locate on map
                    </button>
                    <Link
                      className="btn btn-accent btn-sm"
                      to={`/properties/${property.id}?from=admin`}
                    >
                      Preview
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
          {!filteredProperties.length && (
            <p className="atlas-empty">No properties match these filters.</p>
          )}
        </section>
      )}

      {tab === "Users & Accounts" && (
        <Users
          users={users}
          onChange={onChangeUser}
          onReviewOwnerApplication={contentProps.onReviewOwnerApplication}
          currentUser={currentUser}
          createOpen={createOpen}
          onCloseCreate={() => setCreateOpen(false)}
        />
      )}

      {tab === "System" && <System system={system} onLoad={onLoadSystem} />}
      {tab === "Accommodations" && (
        <AdminReviewPanel
          propertyRequests={propertyRequests}
          onReviewPropertyRequest={contentProps.onReviewPropertyRequest}
        />
      )}
    </DashboardLayout>
  );
}
