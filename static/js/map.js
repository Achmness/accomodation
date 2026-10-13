/* Google Maps for Staybnb. Three modes, chosen by data-map on the element:
     overview - many markers with an info window (home page, dashboards, atlas)
     view     - one marker (listing page)
     picker   - click / drag a marker; writes #lat and #lng (accommodation form)
   Without GOOGLE_MAPS_API_KEY this shows a notice and the lat/lng inputs still work. */
(function () {
  const DEFAULT = { lat: 10.3157, lng: 123.8854 }; // Cebu City, change to your area

  document.addEventListener("DOMContentLoaded", () => {
    if (window.GMAPS_READY) return;
    document.querySelectorAll("[data-map]").forEach((el) => {
      el.classList.add("map--nokey");
      el.innerHTML = "<p>Add <code>GOOGLE_MAPS_API_KEY</code> to your <code>.env</code> file to turn on the map.</p>";
    });
  });

  window.initMaps = async function () {
    const { Map, InfoWindow } = await google.maps.importLibrary("maps");
    const { AdvancedMarkerElement } = await google.maps.importLibrary("marker");
    document.querySelectorAll("[data-map]").forEach((el) => build(el, Map, InfoWindow, AdvancedMarkerElement));
  };

  const toLiteral = (p) => (typeof p.lat === "function" ? { lat: p.lat(), lng: p.lng() } : p);

  function build(el, Map, InfoWindow, Marker) {
    const mode = el.dataset.map;
    const pts = JSON.parse(el.dataset.points || "[]");
    const map = new Map(el, {
      center: pts.length ? { lat: pts[0].lat, lng: pts[0].lng } : DEFAULT,
      zoom: pts.length ? 15 : 11,
      mapId: "DEMO_MAP_ID", // replace with your own Map ID for custom styling
      streetViewControl: false,
      mapTypeControl: true,
    });

    if (mode === "picker") return picker(map, el, pts, Marker);

    const info = new InfoWindow();
    const bounds = new google.maps.LatLngBounds();
    pts.forEach((p) => {
      const m = new Marker({ map, position: { lat: p.lat, lng: p.lng }, title: p.name });
      bounds.extend(m.position);
      if (mode !== "overview") return;
      m.addListener("click", () => {
        const box = document.createElement("div");
        const b = document.createElement("strong");
        b.textContent = p.name;
        const small = document.createElement("div");
        small.textContent = p.type + " · ₱" + Number(p.price).toLocaleString();
        const a = document.createElement("a");
        a.href = (el.dataset.linkBase || "/listing/") + p.id + (el.dataset.linkSuffix || "");
        a.textContent = "Open";
        box.append(b, small, a);
        info.setContent(box);
        info.open({ map, anchor: m });
      });
    });
    if (mode === "overview" && pts.length > 1) map.fitBounds(bounds, 60);
  }

  function picker(map, el, pts, Marker) {
    const lat = document.getElementById("lat");
    const lng = document.getElementById("lng");
    const readonly = el.dataset.readonly === "1";
    let marker = null;

    function place(pos, pan) {
      if (!marker) {
        marker = new Marker({ map, position: pos, gmpDraggable: !readonly });
        if (!readonly) marker.addListener("dragend", () => sync(toLiteral(marker.position)));
      }
      marker.position = pos;
      if (pan) map.panTo(pos);
      sync(pos, true);
    }
    function sync(pos, skipMarker) {
      lat.value = Number(pos.lat).toFixed(6);
      lng.value = Number(pos.lng).toFixed(6);
    }

    if (pts.length) place({ lat: pts[0].lat, lng: pts[0].lng });
    if (readonly) return;

    map.addListener("click", (e) => place(e.latLng.toJSON()));
    [lat, lng].forEach((i) => i.addEventListener("change", () => {
      const a = parseFloat(lat.value), b = parseFloat(lng.value);
      if (!isNaN(a) && !isNaN(b)) place({ lat: a, lng: b }, true);
    }));

    const search = document.getElementById("map-search");
    const go = async () => {
      if (!search.value.trim()) return;
      const { Geocoder } = await google.maps.importLibrary("geocoding");
      new Geocoder().geocode({ address: search.value }, (res, status) => {
        if (status === "OK") { place(res[0].geometry.location.toJSON(), true); map.setZoom(17); }
        else alert("Couldn't find that place (" + status + "). Make sure the Geocoding API is enabled.");
      });
    };
    document.getElementById("map-search-btn")?.addEventListener("click", go);
    search?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } });
    document.getElementById("map-locate")?.addEventListener("click", () => {
      navigator.geolocation?.getCurrentPosition(
        (r) => { place({ lat: r.coords.latitude, lng: r.coords.longitude }, true); map.setZoom(17); },
        () => alert("Location permission was denied.")
      );
    });
  }
})();
