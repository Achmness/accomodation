import "./StaffAccess.css";
import { useEffect, useState } from "react";
import { api } from "../../services/api.js";

function StaffAccess({ property, staffEmail, setStaffEmail, run }) {
  const [staff, setStaff] = useState([]);
  const [message, setMessage] = useState("");
  const load = () =>
    api(`/api/dashboard/accommodations/${property.id}/staff/`).then((data) =>
      setStaff(data.staff),
    );
  useEffect(() => {
    load().catch((error) => setMessage(error.message));
  }, [property.id]);
  return (
    <section className="staff-access">
      <h3>Staff access</h3>
      <form
        className="add-room-form"
        onSubmit={(event) => {
          event.preventDefault();
          run(async () => {
            await api(`/api/dashboard/accommodations/${property.id}/staff/`, {
              method: "POST",
              body: { email: staffEmail[property.id] },
            });
            await load();
          }, "Staff access added.");
        }}
      >
        <input
          type="email"
          required
          placeholder="Staff account email"
          value={staffEmail[property.id] || ""}
          onChange={(event) =>
            setStaffEmail((old) => ({
              ...old,
              [property.id]: event.target.value,
            }))
          }
        />
        <button className="btn btn-sand">Add staff</button>
      </form>
      {message && <small>{message}</small>}
      {staff.map((item) => (
        <div className="staff-row" key={item.id}>
          <span>
            {item.name} · {item.email}
          </span>
          <label>
            <input
              type="checkbox"
              checked={item.can_edit_details}
              onChange={(event) =>
                run(async () => {
                  await api(
                    `/api/dashboard/accommodations/${property.id}/staff/`,
                    {
                      method: "PATCH",
                      body: {
                        staff_id: item.id,
                        can_edit_details: event.target.checked,
                        can_edit_location: item.can_edit_location,
                        can_confirm_cash_payments: item.can_confirm_cash_payments,
                      },
                    },
                  );
                  await load();
                })
              }
            />{" "}
            Details
          </label>
          <label>
            <input
              type="checkbox"
              checked={item.can_edit_location}
              onChange={(event) =>
                run(async () => {
                  await api(
                    `/api/dashboard/accommodations/${property.id}/staff/`,
                    {
                      method: "PATCH",
                      body: {
                        staff_id: item.id,
                        can_edit_details: item.can_edit_details,
                        can_edit_location: event.target.checked,
                        can_confirm_cash_payments: item.can_confirm_cash_payments,
                      },
                    },
                  );
                  await load();
                })
              }
            />{" "}
            Location
          </label>
          <label>
            <input type="checkbox" checked={item.can_confirm_cash_payments} onChange={(event) => run(async () => {
              await api(`/api/dashboard/accommodations/${property.id}/staff/`, { method: "PATCH", body: {
                staff_id: item.id, can_edit_details: item.can_edit_details,
                can_edit_location: item.can_edit_location, can_confirm_cash_payments: event.target.checked,
              }});
              await load();
            })} /> Cash payments
          </label>
          <button
            className="btn btn-line btn-sm"
            onClick={() =>
              run(async () => {
                await api(
                  `/api/dashboard/accommodations/${property.id}/staff/`,
                  { method: "DELETE", body: { staff_id: item.id } },
                );
                await load();
              })
            }
          >
            Remove
          </button>
        </div>
      ))}
    </section>
  );
}

export default StaffAccess;
