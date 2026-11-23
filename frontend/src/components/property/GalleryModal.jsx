import "./GalleryModal.css";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../services/api.js";
import LocationMap from "../maps/LocationMap.jsx";

const categoryLabels = { room: "Rooms", bathroom: "Bathroom", exterior: "Building & Facilities", building: "Building & Facilities", facility: "Building & Facilities", common_area: "Building & Facilities", kitchen: "Dining", dining: "Dining", general: "All Photos", other: "All Photos" };
const tabs = ["Prices", "Photos", "Reviews", "Info", "Map"];

function ReviewsPanel({ property, user }) {
  const [summary, setSummary] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [languages, setLanguages] = useState([]);
  const [filters, setFilters] = useState({ sort: "relevant", rating: "all", language: "all" });
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [eligible, setEligible] = useState([]);
  const [category, setCategory] = useState("full");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [editingReview, setEditingReview] = useState(null);
  const load = async (nextPage = 1, reset = true) => {
    const query = new URLSearchParams({ ...filters, page: String(nextPage), page_size: "8" });
    const [list, aggregate] = await Promise.all([api(`/api/properties/${property.id}/reviews/?${query}`), api(`/api/properties/${property.id}/reviews/summary/`)]);
    setSummary(aggregate);
    setLanguages(list.languages || []);
    setReviews((old) => reset ? list.results : [...old, ...list.results]);
    setPage(nextPage);
    setHasMore(Boolean(list.next));
  };
  useEffect(() => { load().catch((e) => setNotice(e.message)); }, [property.id, filters.sort, filters.rating, filters.language]);
  useEffect(() => {
    if (user?.role === "seeker") api(`/api/properties/${property.id}/reviews/eligible/`).then((d) => setEligible(d.bookings)).catch(() => {});
  }, [property.id, user?.id]);
  const summaryData = summary?.summary?.categories?.[category];
  return <div className="gallery-reviews">
    <header className="review-score"><strong>{summary?.rating == null ? "—" : `${summary.rating}/10`}</strong><span>{summary?.rating_description || "No ratings yet"}</span><small>{summary?.total || 0} ratings · {summary?.verified || 0} verified reviews</small></header>
    <section className="review-summary"><h3>Guest feedback summary</h3>
      <div className="review-summary-filters">{[["full","Full Summary"],["facilities","Facilities & Amenities"],["room_comfort","Room Comfort"],["food_drinks","Food & Drinks"],["staff_service","Staff & Service"],["location_accessibility","Location & Accessibility"]].map(([key,label]) => <button key={key} className={category===key?"selected":""} onClick={()=>setCategory(key)}>{label}</button>)}</div>
      {summary?.summary?.available ? (summaryData?.available===false?<p>Not enough guest feedback in this category yet.</p>:<><p>{summaryData?.count ? `${summaryData.count} genuine review${summaryData.count===1?"":"s"} · average ${summaryData.average_rating ?? summaryData.average}/10` : "No category-specific ratings have been submitted yet."}</p>{(summaryData?.examples||[]).map((item,index)=><blockquote key={`${item.guest}-${index}`}>“{item.text}” <small>— {item.guest}</small></blockquote>)}</>) : <p>Summary will appear after at least three verified reviews.</p>}
      {summary?.summary?.available&&<div className="review-helpful">Was this summary helpful? <button onClick={()=>api(`/api/properties/${property.id}/reviews/helpful/`,{method:"POST",body:{helpful:true}}).then(()=>setNotice("Thanks for your feedback."))} disabled={!user}>Yes</button><button onClick={()=>api(`/api/properties/${property.id}/reviews/helpful/`,{method:"POST",body:{helpful:false}}).then(()=>setNotice("Thanks for your feedback."))} disabled={!user}>No</button></div>}
    </section>
    <section className="review-distribution"><h3>Rating distribution</h3>{(summary?.distribution||[]).map((band)=><div className="rating-bar" key={band.key}><span>{band.label}</span><div><i style={{width:`${band.percentage}%`}}/></div><small>{band.percentage}%</small></div>)}</section>
    {eligible.length>0&&user?.role==="seeker"&&<form className="review-form" onSubmit={async(e)=>{e.preventDefault();const form=e.currentTarget;setBusy(true);const data=Object.fromEntries(new FormData(form));try{await api(`/api/properties/${property.id}/reviews/submit/`,{method:"POST",body:data});setNotice("Your verified review was submitted.");setEligible([]);await load();form.reset();}catch(err){setNotice(err.message);}finally{setBusy(false);}}}><h3>Review your completed stay</h3><label>Completed booking<select name="booking_id" required>{eligible.map((b)=><option value={b.id} key={b.id}>Booking #{b.id} · {b.move_in}</option>)}</select></label><label>Rating (1–10)<input name="rating" type="number" min="1" max="10" required/></label><label>Language<input name="language" defaultValue="English" maxLength="35"/></label><label>Your review<textarea name="review_text" minLength="5" maxLength="4000" required/></label><div className="review-category-inputs">{[["facilities_rating","Facilities"],["room_comfort_rating","Room comfort"],["cleanliness_rating","Cleanliness"],["staff_service_rating","Staff service"],["location_rating","Location"]].map(([key,label])=><label key={key}>{label}<input name={key} type="number" min="1" max="10"/></label>)}</div><button className="btn btn-dark" disabled={busy}>{busy?"Submitting…":"Submit review"}</button></form>}
    <div className="review-controls"><label>Sort by<select value={filters.sort} onChange={e=>setFilters({...filters,sort:e.target.value})}><option value="relevant">Most Relevant</option><option value="newest">Newest</option><option value="highest">Highest Rating</option><option value="lowest">Lowest Rating</option></select></label><label>Guest rating<select value={filters.rating} onChange={e=>setFilters({...filters,rating:e.target.value})}><option value="all">All</option>{["excellent","very_good","good","fair","poor"].map(x=><option key={x} value={x}>{x.replace("_"," ")}</option>)}</select></label><label>Language<select value={filters.language} onChange={e=>setFilters({...filters,language:e.target.value})}><option value="all">All</option>{languages.map(l=><option key={l}>{l}</option>)}</select></label><button onClick={()=>setFilters({sort:"relevant",rating:"all",language:"all"})}>Reset all filters</button></div>
    {notice&&<p role="status">{notice}</p>}{reviews.map(r=><article className="guest-review" key={r.id}><header><strong>{r.rating}/10</strong><span>{r.guest_name}</span><small>{new Date(r.review_date).toLocaleDateString()} · {r.language}</small></header><span className="verified-review">✓ Verified booking</span>{editingReview===r.id?<form onSubmit={async(e)=>{e.preventDefault();const body=Object.fromEntries(new FormData(e.currentTarget));try{await api(`/api/reviews/${r.id}/`,{method:"PATCH",body});setEditingReview(null);await load();}catch(err){setNotice(err.message);}}}><label>Rating<input name="rating" type="number" min="1" max="10" defaultValue={r.rating}/></label><label>Language<input name="language" defaultValue={r.language}/></label><label>Review<textarea name="review_text" defaultValue={r.review_text}/></label><button className="btn btn-dark btn-sm">Save review</button><button type="button" className="btn btn-line btn-sm" onClick={()=>setEditingReview(null)}>Cancel</button></form>:<><p>{r.review_text}</p>{r.source&&<small>Source: {r.source}</small>}</>}{r.is_mine&&<div className="review-owner-actions"><button className="btn btn-line btn-sm" onClick={()=>setEditingReview(r.id)}>Edit</button><button className="btn btn-line btn-sm" onClick={async()=>{if(!window.confirm("Delete your review?"))return;try{await api(`/api/reviews/${r.id}/`,{method:"DELETE"});await load();}catch(err){setNotice(err.message);}}}>Delete</button></div>}</article>)}
    {!reviews.length&&<p className="empty">No guest reviews have been submitted yet.</p>}{hasMore&&<button className="btn btn-line" onClick={()=>load(page+1,false).catch(e=>setNotice(e.message))}>Show more</button>}
  </div>;
}

export default function GalleryModal({ property, user, onClose, startTab="Photos", photosOnly=false, onChangeImage }) {
  const images = useMemo(() => [...(property.images||[]).filter(img=>!img.room_id), ...(property.room_list||[]).flatMap((room)=>(room.images||[]).map(img=>({...img,room_label:room.label})))], [property]);
  const categories = useMemo(() => { const counts={"All Photos":images.length};images.forEach(i=>{const label=categoryLabels[i.category]||"All Photos";if(label!=="All Photos")counts[label]=(counts[label]||0)+1;});return Object.entries(counts);},[images]);
  const [tab,setTab]=useState(startTab);const [filter,setFilter]=useState("All Photos");const [viewer,setViewer]=useState(-1);const [favorite,setFavorite]=useState(()=>JSON.parse(localStorage.getItem(`staybnb-favorite-${property.id}`)||"false"));const [shared,setShared]=useState("");
  const activeTab=photosOnly?"Photos":tab;
  const shown=images.filter(i=>filter==="All Photos"||(categoryLabels[i.category]||"All Photos")===filter);
  useEffect(()=>{const handle=e=>{if(e.key==="Escape"){if(viewer>=0)setViewer(-1);else onClose();}if(viewer>=0&&e.key==="ArrowRight")setViewer(v=>(v+1)%shown.length);if(viewer>=0&&e.key==="ArrowLeft")setViewer(v=>(v-1+shown.length)%shown.length);};window.addEventListener("keydown",handle);document.body.style.overflow="hidden";return()=>{window.removeEventListener("keydown",handle);document.body.style.overflow="";};},[viewer,shown.length,onClose]);
  const toggleFavorite=()=>{const value=!favorite;setFavorite(value);localStorage.setItem(`staybnb-favorite-${property.id}`,JSON.stringify(value));};
  return <div className="gallery-overlay" role="dialog" aria-modal="true" aria-label={photosOnly?`${property.name} photo gallery`:`${property.name} gallery`} onMouseDown={e=>e.target===e.currentTarget&&onClose()}>
    <div className="gallery-modal"><header className="gallery-header"><div><h2>{property.name}</h2><small>{property.address}{property.city?`, ${property.city}`:""}</small></div><div className="gallery-header-actions"><button onClick={async()=>{try{if(navigator.share)await navigator.share({title:property.name,url:location.href});else{await navigator.clipboard.writeText(location.href);setShared("Link copied");}}catch{}}} aria-label="Share property">↗ Share</button><button onClick={toggleFavorite} aria-pressed={favorite} aria-label="Favorite property">{favorite?"♥":"♡"} Favorite</button><button className="gallery-close" onClick={onClose} aria-label="Close gallery">×</button></div></header>
    {!photosOnly&&<nav className="gallery-tabs" aria-label="Property details tabs">{tabs.map(x=><button key={x} className={tab===x?"active":""} onClick={()=>setTab(x)}>{x}</button>)}</nav>}{shared&&<small role="status">{shared}</small>}
    <div className="gallery-body">{activeTab==="Photos"&&<><nav className="gallery-categories" aria-label="Photo categories">{categories.map(([name,count])=><button key={name} className={filter===name?"active":""} onClick={()=>setFilter(name)}>{name} ({count})</button>)}</nav><div className="gallery-grid">{shown.map((img,index)=><button key={img.id} className={`gallery-image g${index%7}`} onClick={()=>setViewer(index)}><img className="property-photo-media" src={img.url} alt={img.caption||`${property.name} ${categoryLabels[img.category]||"photo"}`}/><span>{img.caption||img.room_label||categoryLabels[img.category]||""}</span></button>)}</div>{!shown.length&&<p className="empty">No photos in this category yet.</p>}</>}
    {!photosOnly&&activeTab==="Reviews"&&<ReviewsPanel property={property} user={user}/>}
    {!photosOnly&&activeTab==="Prices"&&<section className="gallery-info"><h3>Rental prices</h3>{(property.rental_pricing||[]).map(p=><p key={p.id}>{p.room_id?property.room_list.find(r=>r.id===p.room_id)?.label:"Property"} · {p.period} · ₱{Number(p.price).toLocaleString()} · minimum {p.minimum_duration} period(s)</p>)}{!property.rental_pricing?.length&&<p>Contact the owner for current rental rates.</p>}</section>}
    {!photosOnly&&activeTab==="Info"&&<section className="gallery-info"><h3>{property.name}</h3><p>{property.description||"No property description provided."}</p><p>{property.facilities}</p><p>{property.rules}</p></section>}
    {!photosOnly&&activeTab==="Map"&&<section className="gallery-map">{property.lat!=null&&property.lng!=null?<LocationMap points={[property]} className="map-frame detail-map"/>:<p>Location has not been pinned yet.</p>}</section>}
    </div></div>
    {viewer>=0&&shown[viewer]&&<div className="image-viewer" role="dialog" aria-modal="true"><button className="viewer-close" onClick={()=>setViewer(-1)}>×</button><button className="viewer-prev" onClick={()=>setViewer((viewer-1+shown.length)%shown.length)} aria-label="Previous photo">‹</button><figure><img src={shown[viewer].url} alt={shown[viewer].caption||property.name}/><figcaption>{shown[viewer].caption||shown[viewer].room_label||categoryLabels[shown[viewer].category]}</figcaption><small>{viewer+1} / {shown.length}</small></figure><button className="viewer-next" onClick={()=>setViewer((viewer+1)%shown.length)} aria-label="Next photo">›</button></div>}
  </div>;
}
