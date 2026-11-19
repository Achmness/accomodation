import "./Users.css";
import { useState } from "react";
import Notice from "../common/Notice.jsx";

function Users({ users, onChange }) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const change = async (payload, method) => {
    setError(false);
    setMessage("");
    try {
      await onChange(payload, method);
      setMessage("Changes saved.");
      return true;
    } catch (requestError) {
      setMessage(requestError.message);
      setError(true);
      return false;
    }
  };
  const submit = async (event) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const values = Object.fromEntries(new FormData(formElement).entries());
    if (await change(values, "POST")) formElement.reset();
  };
  return (
    <div className="dashboard-content">
      <span className="eyebrow">Administration</span>
      <h2 className="h-sm">Users &amp; accounts</h2>
      <form className="panel user-create-form" onSubmit={submit}>
        <h2 className="h-sm">Create account</h2>
        <div className="form-grid">
          <label>
            Name
            <input name="name" required />
          </label>
          <label>
            Email
            <input name="email" type="email" required />
          </label>
          <label>
            Password
            <input name="password" type="password" minLength="8" required />
          </label>
          <label>
            Role
            <select name="role">
              {["admin", "owner", "staff", "seeker"].map((role) => (
                <option key={role}>{role}</option>
              ))}
            </select>
          </label>
        </div>
        <button className="btn btn-dark">Create account</button>
        <Notice error={error}>{message}</Notice>
      </form>
      <section className="panel">
        <h2 className="h-sm">All accounts</h2>
        {users.map((item) => (
          <div className="user-row" key={item.id}>
            <div>
              <strong>{item.name}</strong>
              <small>{item.email}</small>
            </div>
            <select
              value={item.role}
              onChange={(event) =>
                change({ id: item.id, role: event.target.value }, "PATCH")
              }
            >
              <option>admin</option>
              <option>owner</option>
              <option>staff</option>
              <option>seeker</option>
            </select>
            <button
              className={`btn btn-sm ${item.active ? "btn-line" : "btn-sand"}`}
              onClick={() =>
                change({ id: item.id, active: !item.active }, "PATCH")
              }
            >
              {item.active ? "Deactivate" : "Activate"}
            </button>
            <span className="chip">{item.active ? "active" : "inactive"}</span>
          </div>
        ))}
      </section>
    </div>
  );
}

export default Users;
