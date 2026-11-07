(function () {
  const modal = document.getElementById("property-modal");
  if (!modal) return;

  const title = document.getElementById("property-modal-title");
  const summary = document.getElementById("property-modal-summary");
  const body = document.getElementById("property-modal-body");
  const tabs = Array.from(modal.querySelectorAll("[data-property-tab]"));
  let returnFocus = null;
  let requestId = 0;

  function showTab(name) {
    tabs.forEach((tab) => {
      const active = tab.dataset.propertyTab === name;
      tab.classList.toggle("on", active);
      tab.setAttribute("aria-selected", String(active));
    });

    modal.querySelectorAll("[data-property-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.propertyPanel !== name;
    });

    if (name === "map") {
      const map = modal.querySelector("[data-map='view']");
      if (map && window.initializeMaps) {
        window.initializeMaps(map.parentElement);
        window.requestAnimationFrame(() => map._leafletMap?.invalidateSize());
      }
    }
  }

  function makePanel(name, sections) {
    const panel = document.createElement("section");
    panel.className = "property-modal-panel";
    panel.id = `property-panel-${name}`;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", `property-tab-${name}`);
    panel.dataset.propertyPanel = name;
    panel.hidden = true;
    sections.forEach((section) => {
      if (section) panel.append(section);
    });
    return panel;
  }

  function buildContent(html) {
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const detail = parsed.querySelector("#detail-content");
    if (!detail) throw new Error("The property detail content was not found.");

    const heading = detail.querySelector(".detail-heading");
    const layout = detail.querySelector(".detail-layout");
    if (!heading || !layout) throw new Error("The property detail page is incomplete.");

    title.textContent = heading.querySelector("h1")?.textContent.trim() || "Property details";
    const price = detail.querySelector(".detail-heading-price");
    summary.replaceChildren();
    if (price) summary.append(price.cloneNode(true));

    const main = layout.querySelector(".detail-main");
    const sidebar = layout.querySelector(".detail-sidebar");
    if (!main || !sidebar) throw new Error("The property details are unavailable.");

    const sections = Object.fromEntries(
      ["prices", "rooms", "photos", "facilities", "rules", "owner", "location"].map((id) => [
        id,
        main.querySelector(`#${id}`),
      ])
    );
    const prices = makePanel("prices", [sections.rooms]);
    const photos = makePanel("photos", [sections.photos]);
    const info = makePanel("info", [sections.facilities, sections.rules, sections.owner]);
    const map = makePanel("map", [sections.location]);

    const inquiry = sidebar.querySelector("form[action*='/inquire']");
    const booking = sidebar.querySelector("form[action*='/book']");
    if (booking) {
      booking.classList.add("property-modal-booking");
      prices.append(booking);
    }
    if (inquiry) info.append(inquiry);

    const location = sections.location;
    if (location) {
      const locationSummary = document.createElement("section");
      locationSummary.className = "detail-section property-info-location";
      const locationHeading = location.querySelector(".detail-section-heading");
      if (locationHeading) locationSummary.append(locationHeading.cloneNode(true));
      const address = document.createElement("p");
      address.className = "property-modal-address";
      address.textContent = detail.querySelector(".detail-heading .property-location")?.textContent.trim() || "";
      locationSummary.append(address);
      const showMap = document.createElement("button");
      showMap.className = "property-modal-link";
      showMap.type = "button";
      showMap.textContent = "Show on map";
      showMap.addEventListener("click", () => showTab("map"));
      locationSummary.append(showMap);
      info.prepend(locationSummary);
    }

    body.replaceChildren(prices, photos, info, map);
    modal.querySelectorAll("[data-property-tab]").forEach((tab) => {
      tab.disabled = false;
    });
    showTab("prices");
  }

  async function openProperty(link) {
    returnFocus = link;
    const currentRequest = ++requestId;
    modal.hidden = false;
    document.body.classList.add("property-modal-open");
    title.textContent = "Loading property…";
    summary.replaceChildren();
    body.innerHTML = '<p class="property-modal-loading">Loading property details…</p>';
    tabs.forEach((tab) => {
      tab.disabled = true;
      tab.classList.remove("on");
      tab.setAttribute("aria-selected", "false");
    });
    modal.querySelector(".property-modal-close").focus();

    try {
      const response = await fetch(link.href, {
        headers: { "X-Requested-With": "XMLHttpRequest" },
      });
      if (!response.ok) throw new Error(`Property details could not be loaded (${response.status}).`);
      const html = await response.text();
      if (currentRequest !== requestId) return;
      buildContent(html);
    } catch (error) {
      if (currentRequest !== requestId) return;
      title.textContent = "Unable to load property";
      const errorTitle = document.createElement("h2");
      errorTitle.className = "property-modal-error-title";
      errorTitle.textContent = "Unable to load property";
      body.innerHTML = "";
      const message = document.createElement("p");
      message.className = "property-modal-error";
      message.textContent = error.message || "Please try opening the property again.";
      const fullPage = document.createElement("a");
      fullPage.className = "btn btn-dark";
      fullPage.href = link.href;
      fullPage.textContent = "Open property page";
      body.append(errorTitle, message, fullPage);
    }
  }

  function closeModal() {
    requestId += 1;
    modal.hidden = true;
    document.body.classList.remove("property-modal-open");
    body.replaceChildren();
    if (returnFocus?.isConnected) returnFocus.focus();
  }

  document.addEventListener("click", (event) => {
    const link = event.target.closest("[data-property-open]");
    if (link) {
      event.preventDefault();
      openProperty(link);
      return;
    }

    if (event.target.closest("[data-property-close]")) {
      closeModal();
      return;
    }

    const tab = event.target.closest("[data-property-tab]");
    if (tab && !tab.disabled) showTab(tab.dataset.propertyTab);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !modal.hidden) closeModal();
  });
})();
