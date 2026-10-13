"""Staybnb entry point.  Run:  python app.py"""
from flask import Flask, render_template, g
from config import Config
import db
import security
from routes import public, auth, dashboard


def create_app():
    app = Flask(__name__)
    app.config.from_object(Config)
    db.init_app(app)
    with app.app_context():
        db.init_db()

    app.before_request(security.load_user)
    app.before_request(security.check_csrf)
    app.jinja_env.globals.update(csrf=security.csrf_token, maps_key=lambda: app.config["GOOGLE_MAPS_API_KEY"])
    app.context_processor(lambda: {"user": g.get("user")})

    for bp in (public.bp, auth.bp, dashboard.bp):
        app.register_blueprint(bp)

    @app.errorhandler(400)
    @app.errorhandler(403)
    @app.errorhandler(404)
    def error(e):
        return render_template("error.html", code=e.code, msg=e.description), e.code

    @app.after_request
    def headers(resp):
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["X-Frame-Options"] = "SAMEORIGIN"
        resp.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        return resp

    return app


app = create_app()

if __name__ == "__main__":
    app.run(debug=True)
