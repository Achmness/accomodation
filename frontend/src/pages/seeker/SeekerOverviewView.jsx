import { Link } from "react-router-dom";
import { firstName } from "../../utils/app.js";
import { Avatar, EmptyState, FavoriteCard } from "../../components/seeker/SeekerShared.jsx";

export default function SeekerOverviewView({
  currentUser,
  favoriteProperties,
  avatarAction,
  onRemoveFavorite,
}) {
  return (
    <section className="seeker-view">
      <header className="seeker-hero">
        <div className="seeker-hero-id">
          <Avatar user={currentUser} large />
          <div>
            <span className="eyebrow">My MinglaRent</span>
            <h1>Hi there, {firstName(currentUser.name)}!</h1>
            <p>Let’s help you find a stay you’ll love.</p>
          </div>
        </div>
        {avatarAction}
      </header>

      <section className="seeker-section">
        <div className="seeker-section-head">
          <div>
            <h2>My favorites</h2>
            <p>
              {favoriteProperties.length}{" "}
              {favoriteProperties.length === 1 ? "saved stay" : "saved stays"}
            </p>
          </div>
          {favoriteProperties.length > 0 && (
            <Link className="text-link" to="/my-minglarent?tab=favorites">
              See all favorites
            </Link>
          )}
        </div>
        {favoriteProperties.length ? (
          <div className="seeker-fav-grid seeker-fav-grid--preview">
            {favoriteProperties.slice(0, 3).map((property) => (
              <FavoriteCard
                key={property.id}
                property={property}
                onRemove={onRemoveFavorite}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            title="Your next stay (0 stays)"
            body="Tap the heart on a property to keep it close."
          />
        )}
      </section>
    </section>
  );
}
