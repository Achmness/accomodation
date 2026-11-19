import "./RentalPricingEditor.css";
import { useEffect, useState } from "react";
import { api } from "../../services/api.js";

export default function RentalPricingEditor({ property }) {
  const [rows,setRows]=useState([]);const [error,setError]=useState("");const [saving,setSaving]=useState(false);
  const load=()=>api(`/api/properties/${property.id}/pricing/`).then(d=>setRows(d.pricing)).catch(e=>setError(e.message));
  useEffect(()=>{load();},[property.id]);
  const submit=async(e)=>{e.preventDefault();setSaving(true);setError("");const body=Object.fromEntries(new FormData(e.currentTarget));body.room=body.room||null;try{await api(`/api/properties/${property.id}/pricing/`,{method:"POST",body});e.currentTarget.reset();await load();}catch(err){setError(err.message);}finally{setSaving(false);}};
  const deactivate=async(id)=>{try{await api(`/api/properties/${property.id}/pricing/`,{method:"DELETE",body:{id}});await load();}catch(e){setError(e.message);}};
  return <section className="rental-pricing-editor"><h3>Rental prices</h3>{error&&<p role="alert">{error}</p>}<div>{rows.map(row=><div className="pricing-row" key={row.id}><span>{row.room?property.room_list.find(r=>r.id===row.room)?.label:"Property"} · {row.period} · ₱{Number(row.price).toLocaleString()} · min {row.minimum_duration}</span><button className="btn btn-line btn-sm" onClick={()=>deactivate(row.id)}>Deactivate</button></div>)}</div><form className="add-room-form" onSubmit={submit}><select name="room"><option value="">Property rate</option>{property.room_list.map(room=><option key={room.id} value={room.id}>{room.label}</option>)}</select><select name="period" required><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select><input name="price" type="number" min="0.01" step="0.01" placeholder="Price in PHP" required/><input name="minimum_duration" type="number" min="1" max="24" defaultValue="1" required/><select name="first_installment_due"><option value="on_move_in">First due on move-in</option><option value="before_move_in">First due before move-in</option></select><button className="btn btn-sand" disabled={saving}>{saving?"Saving…":"Add rate"}</button></form></section>;
}
