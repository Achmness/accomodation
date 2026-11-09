/* Leaflet/OpenStreetMap map modes: overview, view, and editable pin picker. */
(function () {
  const DEFAULT = { lat: 10.3157, lng: 123.8854 };
  const TILE_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
  const ATTRIBUTION =
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

  window.initializeMaps = (root = document) => {
    root.querySelectorAll("[data-map]").forEach(build);
  };
  document.addEventListener("DOMContentLoaded", () => window.initializeMaps());

  function build(el) {
    if (el.dataset.mapReady === "1") return;
    if (typeof L === "undefined") {
      el.textContent = "The map library could not load. Check your internet connection and reload.";
      return;
    }

    el.dataset.mapReady = "1";
    const mode = el.dataset.map;
    const points = JSON.parse(el.dataset.points || "[]");
    const initial = points.length
      ? { lat: Number(points[0].lat), lng: Number(points[0].lng) }
      : DEFAULT;
    const mapOptions = mode === "results"
      ? { scrollWheelZoom: false, dragging: false }
      : {};
    const map = L.map(el, mapOptions).setView(
      [initial.lat, initial.lng],
      points.length ? 15 : 11
    );

    L.tileLayer(TILE_URL, {
      maxZoom: 19,
      attribution: ATTRIBUTION,
    }).addTo(map);

    if (mode === "picker") {
      picker(map, points, el.dataset.readonly === "1");
      return;
    }

    const markers = [];
    const markersById = new Map();
    points.forEach((point) => {
      const position = [Number(point.lat), Number(point.lng)];
      const marker = mode === "results"
        ? L.circleMarker(position, {
            radius: 8,
            color: "#ffeb97",
            weight: 2,
            fillColor: "#583714",
            fillOpacity: 0.95,
            className: "property-map-marker",
          }).addTo(map)
        : L.marker(position).addTo(map);
      markers.push(marker);
      markersById.set(String(point.id), marker);
      if (mode === "overview" || mode === "results") marker.bindPopup(popupContent(point, el));
      else if (point.name) marker.bindPopup(document.createTextNode(point.name));
    });

    if (mode === "results") {
      const cards = document.querySelectorAll("[data-property-id]");
      const setHighlight = (id, highlighted) => {
        const card = Array.from(cards).find((item) => item.dataset.propertyId === String(id));
        const marker = markersById.get(String(id));
        if (card) card.classList.toggle("is-highlighted", highlighted);
        if (marker) {
          marker.setStyle({
            radius: highlighted ? 13 : 8,
            fillColor: highlighted ? "#24160a" : "#583714",
            color: highlighted ? "#a8864a" : "#ffeb97",
            weight: highlighted ? 4 : 2,
          });
          marker.getElement()?.classList.toggle("is-highlighted", highlighted);
          if (highlighted) marker.bringToFront();
        }
      };

      cards.forEach((card) => {
        const id = card.dataset.propertyId;
        card.addEventListener("mouseenter", () => setHighlight(id, true));
        card.addEventListener("mouseleave", () => setHighlight(id, false));
        card.addEventListener("focusin", () => setHighlight(id, true));
        card.addEventListener("focusout", () => setHighlight(id, false));
      });

      markersById.forEach((marker, id) => {
        marker.on("mouseover", () => setHighlight(id, true));
        marker.on("mouseout", () => setHighlight(id, false));
      });
    }

    if ((mode === "overview" || mode === "results") && markers.length > 1) {
      map.fitBounds(L.featureGroup(markers).getBounds().pad(0.12));
    } else if (mode === "results" && markers.length === 0) {
      map.setView([DEFAULT.lat, DEFAULT.lng], 11);
    }
    el._leafletMap = map;
  }

  function popupContent(point, el) {
    const box = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = point.name || "Accommodation";
    box.append(name);

    const details = document.createElement("div");
    details.textContent = `${point.type || ""} · ₱${Number(point.price || 0).toLocaleString()}`;
    box.append(details);

    const link = document.createElement("a");
    link.href =
      (el.dataset.linkBase || "/listing/") +
      encodeURIComponent(point.id) +
      (el.dataset.linkSuffix || "");
    link.textContent = "Open";
    box.append(link);
    return box;
  }

  function picker(map, points, readonly) {
    const lat = document.getElementById("lat");
    const lng = document.getElementById("lng");
    let marker = null;

    function sync(position) {
      lat.value = Number(position.lat).toFixed(6);
      lng.value = Number(position.lng).toFixed(6);
    }

    function place(position, pan) {
      const coordinates = [Number(position.lat), Number(position.lng)];
      if (!marker) {
        marker = L.marker(coordinates, { draggable: !readonly }).addTo(map);
        if (!readonly) marker.on("dragend", () => sync(marker.getLatLng()));
      } else {
        marker.setLatLng(coordinates);
      }
      if (pan) map.panTo(coordinates);
      sync(position);
    }

    if (points.length) place(points[0]);
    if (readonly) return;

    map.on("click", (event) => place(event.latlng));
    [lat, lng].forEach((input) =>
      input.addEventListener("change", () => {
        const latitude = Number(lat.value);
        const longitude = Number(lng.value);
        if (
          Number.isFinite(latitude) &&
          Number.isFinite(longitude) &&
          latitude >= -90 &&
          latitude <= 90 &&
          longitude >= -180 &&
          longitude <= 180
        ) {
          place({ lat: latitude, lng: longitude }, true);
        } else {
          alert("Enter a valid latitude (-90 to 90) and longitude (-180 to 180).");
        }
      })
    );

    const search = document.getElementById("map-search");
    const searchButton = document.getElementById("map-search-btn");
    let searching = false;
    let lastSearch = 0;
    const searchAddress = async () => {
      if (!search || !search.value.trim() || searching) return;
      searching = true;
      if (searchButton) searchButton.disabled = true;
      try {
        const wait = Math.max(0, 1000 - (Date.now() - lastSearch));
        if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
        lastSearch = Date.now();
        const url = new URL("https://nominatim.openstreetmap.org/search");
        url.search = new URLSearchParams({
          format: "jsonv2",
          limit: "1",
          q: search.value.trim(),
        });
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Address search failed (${response.status}).`);
        const results = await response.json();
        if (!results.length) {
          alert("No matching address found. Try a nearby street or city name.");
          return;
        }
        const position = {
          lat: Number(results[0].lat),
          lng: Number(results[0].lon),
        };
        place(position, true);
        map.setZoom(17);
      } catch (error) {
        alert(error.message || "Address search is unavailable. You can place the pin on the map.");
      } finally {
        searching = false;
        if (searchButton) searchButton.disabled = false;
      }
    };

    searchButton?.addEventListener("click", searchAddress);
    search?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        searchAddress();
      }
    });

    document.getElementById("map-locate")?.addEventListener("click", () => {
      if (!navigator.geolocation) {
        alert("Your browser does not support location access.");
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (result) => {
          place({ lat: result.coords.latitude, lng: result.coords.longitude }, true);
          map.setZoom(17);
        },
        () => alert("Couldn't access your location. Check your browser's location permission.")
      );
    });
  }
})();
