from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import UserDocumentViewSet
from .views_templates import (
    DocumentTemplateViewSet, 
    FilledTemplateViewSet,
    CourtFormTemplateViewSet,
    FilledCourtFormViewSet,
    CaseSignatureViewSet,
    PersonalizedTemplateViewSet
)
from .views_versions import CaseDraftVersionViewSet
from .views_annotation_shares import PdfAnnotationShareViewSet

router = DefaultRouter()
# Register specific routes BEFORE generic routes to avoid conflicts
router.register(r'templates', DocumentTemplateViewSet, basename='template')
router.register(r'filled-templates', FilledTemplateViewSet, basename='filled-template')
router.register(r'court-form-templates', CourtFormTemplateViewSet, basename='court-form-template')
router.register(r'filled-court-forms', FilledCourtFormViewSet, basename='filled-court-form')
router.register(r'case-signatures', CaseSignatureViewSet, basename='case-signature')
router.register(r'personalized-templates', PersonalizedTemplateViewSet, basename='personalized-template')
router.register(r'draft-versions', CaseDraftVersionViewSet, basename='draft-version')
router.register(r'annotation-shares', PdfAnnotationShareViewSet, basename='annotation-share')
router.register(r'', UserDocumentViewSet, basename='document')

urlpatterns = [
    path('', include(router.urls)),
]
