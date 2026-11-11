import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import "../../static/css/global.css";
import "../../static/css/header.css";
import "../../static/css/navigation.css";
import "../../static/css/footer.css";
import "../../static/css/hero.css";
import "../../static/css/about.css";
import "../../static/css/projects.css";
import "../../static/css/showcase.css";
import "../../static/css/insights.css";
import "../../static/css/skills.css";
import "../../static/css/contact.css";
import "../../static/css/listing.css";
import "../../static/css/auth.css";
import "../../static/css/dashboard.css";
import "leaflet/dist/leaflet.css";
import "./app.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
