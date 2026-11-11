from django.urls import path

from . import views

urlpatterns = [
    path("csrf/", views.csrf, name="csrf"),
    path("auth/me/", views.current_user, name="current-user"),
    path("auth/login/", views.login_view, name="login"),
    path("auth/logout/", views.logout_view, name="logout"),
    path("auth/register/", views.register, name="register"),
    path("home/", views.home_data, name="home"),
    path("properties/", views.properties, name="properties"),
    path("properties/<int:aid>/", views.property_detail, name="property-detail"),
    path("properties/<int:aid>/inquiries/", views.create_inquiry, name="create-inquiry"),
    path("properties/<int:aid>/bookings/", views.create_booking, name="create-booking"),
    path("dashboard/", views.dashboard_home, name="dashboard"),
    path("dashboard/accommodations/", views.dashboard_accommodations, name="dashboard-accommodations"),
    path("dashboard/accommodations/<int:aid>/", views.manage_accommodation, name="manage-accommodation"),
    path("dashboard/accommodations/<int:aid>/rooms/", views.manage_rooms, name="manage-rooms"),
    path("dashboard/accommodations/<int:aid>/staff/", views.manage_staff, name="manage-staff"),
    path("dashboard/requests/", views.manage_requests, name="manage-requests"),
    path("dashboard/users/", views.manage_users, name="manage-users"),
    path("dashboard/system/", views.system_data, name="system-data"),
]
