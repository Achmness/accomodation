import "./SiteFooter.css";
import { Link } from "react-router-dom";
import LogoMark from "./LogoMark.jsx";

function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container footer-top">
        <div>
          <h2>Property, considered differently.</h2>
          <p>
            Staybnb helps you discover, compare and pin the places worth living
            in.
          </p>
        </div>
        <div className="footer-cols">
          <div>
            <h4>Navigate</h4>
            <Link to="/properties">Properties</Link>
            <a href="/#about">About</a>
            <a href="/#map">Map</a>
          </div>
          <div>
            <h4>Accounts</h4>
            <Link to="/login">Log in</Link>
            <Link to="/register">Sign up</Link>
            <Link to="/register">List a property</Link>
          </div>
          <div>
            <h4>Support</h4>
            <a href="mailto:help@staybnb.example">Help center</a>
            <a href="mailto:help@staybnb.example">Safety</a>
            <a href="mailto:help@staybnb.example">Contact</a>
          </div>
        </div>
      </div>
      <div className="footer-brand" aria-hidden="true">
        <LogoMark />
        <span>
          Staybnb
          <br />
          Real Estate
        </span>
      </div>
      <div className="container footer-bottom">
        <span>© 2026 Staybnb</span>
        <span>Privacy Policy · Terms &amp; Conditions</span>
      </div>
    </footer>
  );
}

export default SiteFooter;
