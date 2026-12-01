from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import AuditLogViewSet, FirmActivityPeopleView, FirmActivityView

router = DefaultRouter()
router.register(r'audit-logs', AuditLogViewSet, basename='auditlog')

urlpatterns = [
    path('firm-activity/', FirmActivityView.as_view(), name='firm-activity'),
    path('firm-activity/people/', FirmActivityPeopleView.as_view(), name='firm-activity-people'),
    path('', include(router.urls)),
]
