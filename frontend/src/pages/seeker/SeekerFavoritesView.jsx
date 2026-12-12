import { EmptyState, FavoriteCard, ViewHead } from "../../components/seeker/SeekerShared.jsx";

export default function SeekerFavoritesView({
  favoriteProperties,
  onRemoveFavorite,
  onCompareProperty,
  comparedUnits,
}) {
  return (
    <section className="seeker-view">
      <ViewHead
        eyebrow="Stays"
        title="Favorites"
        subtitle={`${favoriteProperties.length} saved ${
          favoriteProperties.length === 1 ? "property" : "properties"
        }.`}
      />
      {favoriteProperties.length ? (
        <div className="seeker-fav-grid">
          {favoriteProperties.map((property) => (
            <FavoriteCard
              key={property.id}
              property={property}
              onRemove={onRemoveFavorite}
              onCompare={onCompareProperty}
              backOrigin="favorites"
              comparedCount={
                comparedUnits.filter(
                  (unit) => unit.propertyId === property.id,
                ).length
              }
            />
          ))}
        </div>
      ) : (
        <EmptyState
          title="Your next stay (0 stays)"
          body="Save the places you love and they will be waiting here."
        />
      )}
    </section>
  );
}
