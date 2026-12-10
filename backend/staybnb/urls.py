from django.conf import settings
from django.urls import include, path
from django.urls import re_path
from django.views.static import serve

urlpatterns = [path("api/", include("core.urls"))]

if settings.SERVE_MEDIA:
    urlpatterns += [
        re_path(
            r"^media/(?P<path>.*)$",
            serve,
            {"document_root": settings.MEDIA_ROOT},
        )
    ]

if settings.SERVE_STATIC:
    urlpatterns += [
        re_path(
            r"^static/(?P<path>.*)$",
            serve,
            {"document_root": settings.BASE_DIR / "static"},
        )
    ]
