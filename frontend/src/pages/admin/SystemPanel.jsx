import "./SystemPanel.css";
import { useEffect, useState } from "react";
import Notice from "../../components/common/Notice.jsx";

function System({ system, onLoad }) {
  const [error, setError] = useState("");
  useEffect(() => {
    onLoad().catch((requestError) => setError(requestError.message));
  }, []);
  return (
    <div className="dashboard-content">
      <span className="eyebrow">Administration</span>
      <h1>System</h1>
      <Notice error>{error}</Notice>
      {system ? (
        <>
          <div className="dashboard-stats">
            {Object.entries(system.counts).map(([key, value]) => (
              <div key={key}>
                <small>{key.replace("_", " ")}</small>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          <div className="table-card">
            <h2>Database</h2>
            <p>{system.database}</p>
          </div>
        </>
      ) : (
        !error && <p>Loading system information…</p>
      )}
    </div>
  );
}

export default System;
