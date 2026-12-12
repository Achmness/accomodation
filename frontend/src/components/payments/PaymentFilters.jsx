// Search, property, date-range and sort controls for payment transactions.
export default function PaymentFilters({
  query,
  onQueryChange,
  propertyId,
  onPropertyChange,
  properties = [],
  from,
  onFromChange,
  to,
  onToChange,
  sort,
  onSortChange,
}) {
  return (
    <div className="pay-filters">
      <label className="pay-search">
        <span>Search</span>
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Seeker, property, reference"
        />
      </label>
      <label>
        <span>Property</span>
        <select value={propertyId} onChange={(event) => onPropertyChange(event.target.value)}>
          <option value="">All properties</option>
          {properties.map((property) => (
            <option key={property.id} value={property.id}>
              {property.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>From</span>
        <input type="date" value={from} onChange={(event) => onFromChange(event.target.value)} />
      </label>
      <label>
        <span>To</span>
        <input type="date" value={to} onChange={(event) => onToChange(event.target.value)} />
      </label>
      <label>
        <span>Sort</span>
        <select value={sort} onChange={(event) => onSortChange(event.target.value)}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
      </label>
    </div>
  );
}
