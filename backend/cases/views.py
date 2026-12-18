from django.db.models import Q
from rest_framework import viewsets, permissions, status, filters
from rest_framework.decorators import action
from rest_framework.response import Response
from .models import Case, CaseActivity, Hearing, CaseDraft
from .serializers import (
    CaseSerializer, CaseActivitySerializer, 
    HearingSerializer, CaseDraftSerializer
)
from audit.models import AuditLog

from firms.permissions import IsSubscriptionActive

class CaseViewSet(viewsets.ModelViewSet):
    queryset = Case.objects.all()
    serializer_class = CaseSerializer
    permission_classes = [permissions.IsAuthenticated, IsSubscriptionActive]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = [
        'case_title', 'case_number', 'advocate_ref_no', 'unregistered_no', 'registered_case_no',
        'case_no', 'case_year', 'petitioner_name', 'respondent_name', 'court_name', 'cnr_number'
    ]
    ordering_fields = ['created_at', 'next_hearing_date', 'priority', 'filing_date', 'case_title', 'case_number', 'is_registered', 'filing_stage', 'case_year']

    def get_queryset(self):
        user = self.request.user
        queryset = Case.objects.all()
        
        if user.user_type == 'platform_owner':
            return queryset
            
        # Determine the active firm context (supports None for solo)
        active_firm = user.firm
        
        # ── CLIENT FILTERING ──
        if user.user_type == 'client':
            # Filter specifically by the active firm context
            client_profiles = user.client_profiles.filter(firm=active_firm)
            if client_profiles.exists():
                return Case.objects.filter(client__in=client_profiles)
            return Case.objects.none()
        
        # ── FIRM-BASED USERS (Admin, Super Admin, Advocate, Paralegal) ──
        if active_firm:
            queryset = queryset.filter(firm=active_firm)
            
            # Additional filtering for Advocates/Paralegals within a firm
            if user.user_type in ['advocate', 'paralegal']:
                queryset = queryset.filter(
                    Q(assigned_advocate=user) | 
                    Q(assigned_paralegal=user)
                ).distinct()
            
            # Admin branch filtering
            elif user.user_type == 'admin':
                from accounts.models import UserFirmRole
                membership = UserFirmRole.objects.filter(
                    user=user,
                    firm=active_firm,
                    is_active=True,
                    branch__isnull=False
                ).first()
                
                if membership and membership.branch:
                    queryset = queryset.filter(branch=membership.branch)
        
        # ── SOLO ADVOCATE FILTERING ──
        elif user.user_type == 'advocate':
            # Only their own solo cases (where firm is None)
            queryset = queryset.filter(firm=None, solo_advocate=user)
        elif user.user_type == 'paralegal':
            # A solo advocate may explicitly assign a connected paralegal. Keep
            # access limited to that active relationship and the individual case.
            from accounts.models import AdvocateParalegalAssignment
            owners = AdvocateParalegalAssignment.objects.filter(
                paralegal=user, firm__isnull=True, is_active=True,
            ).values('advocate_id')
            queryset = queryset.filter(firm__isnull=True, assigned_paralegal=user, solo_advocate_id__in=owners)
        else:
            queryset = queryset.none()
        
        # Filter by assigned advocate (for advocates to see only their cases)
        assigned_to_me = self.request.query_params.get('assigned_to_me')
        if assigned_to_me and assigned_to_me.lower() == 'true':
            if user.user_type == 'advocate':
                queryset = queryset.filter(assigned_advocate=user)
        
        # Filter by status if provided (e.g. ?status=running)
        status = self.request.query_params.get('status')
        if status:
            queryset = queryset.filter(status=status)
            
        # Helper for Active cases (?is_active=true)
        # Filters out closed, disposed, and judgment cases
        is_active = self.request.query_params.get('is_active')
        if is_active and is_active.lower() == 'true':
            active_statuses = ['running', 'created', 'filed', 'evidence', 'hearing']
            queryset = queryset.filter(status__in=active_statuses)
            
        # Filter by category if provided (e.g. ?category=pre_litigation)
        category = self.request.query_params.get('category')
        if category:
            queryset = queryset.filter(category=category)
            
        # Filter by registration status if provided (e.g. ?is_registered=true / false)
        is_registered = self.request.query_params.get('is_registered')
        if is_registered is not None:
            if is_registered.lower() in ['true', '1', 'registered']:
                queryset = queryset.filter(is_registered=True)
            elif is_registered.lower() in ['false', '0', 'unregistered']:
                queryset = queryset.filter(is_registered=False)
            
        return queryset

    def perform_create(self, serializer):
        from .creation import create_case_for_user
        create_case_for_user(self.request.user, serializer)

    def perform_update(self, serializer):
        old_case = self.get_object()
        old_status = old_case.status
        old_advocate = old_case.assigned_advocate
        
        case = serializer.save()
        new_status = case.status
        new_advocate = case.assigned_advocate
        
        # Auto-assign client to advocate if advocate changed and client has no advocate
        if new_advocate and new_advocate != old_advocate:
            client = case.client
            if not client.assigned_advocate:
                client.assigned_advocate = new_advocate
                client.save()
        
        if old_status != new_status:
            CaseActivity.objects.create(
                case=case,
                performed_by=self.request.user,
                activity_type='status_change',
                description=f"Status changed from {old_status} to {new_status}",
                previous_status=old_status,
                new_status=new_status
            )

        # Automatically recompile Master Case Filing PDF if it exists, so changes to
        # registration number, case type, party names, etc., are immediately updated in the PDF.
        try:
            from documents.models import UserDocument
            from documents.services.pdf_merger import generate_merged_case_filing_pdf
            if UserDocument.objects.filter(case_id=case.id, document_title__icontains='Master Case Filing Pack').exists():
                generate_merged_case_filing_pdf(str(case.id), self.request.user)
        except Exception as e:
            logger.warning(f"Failed to recompile master filing PDF on case update: {e}")

    def destroy(self, request, *args, **kwargs):
        user = request.user
        from rest_framework.exceptions import PermissionDenied
        
        # Only advocates, firm admins, super admins, and platform owners can delete cases
        if user.user_type not in ['advocate', 'admin', 'super_admin', 'platform_owner']:
            raise PermissionDenied("You do not have permission to delete cases.")
            
        instance = self.get_object()
        
        # Verify access for advocates
        if user.user_type == 'advocate':
            if user.firm:
                if instance.firm != user.firm or (instance.assigned_advocate != user and not user.is_staff):
                    raise PermissionDenied("You can only delete cases assigned to you.")
            else:
                if instance.solo_advocate != user:
                    raise PermissionDenied("You can only delete your own cases.")
        elif user.user_type == 'admin':
            if instance.firm != user.firm:
                raise PermissionDenied("You can only delete cases in your law firm.")
                
        case_title = instance.case_title or instance.case_number or str(instance.id)
        try:
            from audit.models import AuditLog
            AuditLog.objects.create(
                user=user,
                action='delete',
                resource_type='case',
                resource_id=str(instance.id),
                details=f"Deleted case: {case_title}"
            )
        except Exception:
            pass
            
        instance.delete()
        return Response({"detail": f"Case '{case_title}' deleted successfully.", "deleted": True}, status=status.HTTP_200_OK)

class HearingViewSet(viewsets.ModelViewSet):
    queryset = Hearing.objects.all()
    serializer_class = HearingSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Hearing.objects.filter(case__firm=self.request.user.firm)

class CaseDraftViewSet(viewsets.ModelViewSet):
    queryset = CaseDraft.objects.all()
    serializer_class = CaseDraftSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return CaseDraft.objects.filter(case__firm=self.request.user.firm)


    # ==================== ADVOCATE CASES ENDPOINT ====================

    @action(detail=False, methods=['get'], url_path='by-advocate')
    def by_advocate(self, request):
        """
        Get all cases for a specific advocate with pagination and search.

        GET /api/cases/by-advocate/?advocate_id=<uuid>
        Optional filters: ?search=, ?status=, ?category=, ?page=, ?page_size=
        """
        from accounts.models import CustomUser
        from rest_framework.exceptions import PermissionDenied, ValidationError
        from rest_framework.pagination import PageNumberPagination

        advocate_id = request.query_params.get('advocate_id')
        if not advocate_id:
            return Response({'error': 'advocate_id is required'}, status=400)

        try:
            advocate = CustomUser.objects.get(id=advocate_id, user_type='advocate')
        except CustomUser.DoesNotExist:
            return Response({'error': 'Advocate not found'}, status=404)

        user = request.user

        # Permission: platform_owner sees all; firm users must share the same firm;
        # the advocate themselves can see their own cases
        if user.user_type != 'platform_owner':
            if user != advocate:
                if not user.firm or advocate.firm != user.firm:
                    raise PermissionDenied("You do not have access to this advocate's cases.")

        # Build queryset — covers both firm-based and solo advocate cases
        if advocate.firm:
            queryset = Case.objects.filter(firm=advocate.firm, assigned_advocate=advocate)
        else:
            queryset = Case.objects.filter(solo_advocate=advocate)

        # Search
        search = request.query_params.get('search', '').strip()
        if search:
            from django.db.models import Q
            queryset = queryset.filter(
                Q(case_title__icontains=search) |
                Q(case_number__icontains=search) |
                Q(petitioner_name__icontains=search) |
                Q(respondent_name__icontains=search) |
                Q(court_name__icontains=search) |
                Q(cnr_number__icontains=search)
            )

        # Filters
        status_filter = request.query_params.get('status')
        if status_filter:
            queryset = queryset.filter(status=status_filter)

        category_filter = request.query_params.get('category')
        if category_filter:
            queryset = queryset.filter(category=category_filter)

        queryset = queryset.order_by('-created_at')

        # Paginate
        paginator = PageNumberPagination()
        page_size = request.query_params.get('page_size')
        if page_size:
            try:
                paginator.page_size = int(page_size)
            except ValueError:
                pass

        page = paginator.paginate_queryset(queryset, request)
        serializer = self.get_serializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    # ==================== E-COURTS INTEGRATION ENDPOINTS ====================
    
    @action(detail=False, methods=['post'])
    def import_from_ecourts(self, request):
        return Response({'code': 'legacy_ecourts_disabled',
                         'detail': 'Use the reviewed court-import workflow.'}, status=410)
    
    @action(detail=False, methods=['post'])
    def search_ecourts_by_party(self, request):
        return Response({'code': 'legacy_ecourts_disabled',
                         'detail': 'Use the reviewed court-import workflow.'}, status=410)
    
    @action(detail=False, methods=['post'])
    def search_ecourts_by_advocate(self, request):
        return Response({'code': 'legacy_ecourts_disabled',
                         'detail': 'Use the reviewed court-import workflow.'}, status=410)
    
    @action(detail=False, methods=['post'])
    def search_ecourts_by_filing_number(self, request):
        return Response({'code': 'legacy_ecourts_disabled',
                         'detail': 'Use the reviewed court-import workflow.'}, status=410)
    
    @action(detail=False, methods=['post'])
    def get_cause_list(self, request):
        return Response({'code': 'legacy_ecourts_disabled',
                         'detail': 'Use the reviewed court-import workflow.'}, status=410)
    
    @action(detail=True, methods=['post'])
    def sync_with_ecourts(self, request, pk=None):
        return Response({'code': 'legacy_ecourts_disabled',
                         'detail': 'Use the reviewed court-import workflow.'}, status=410)
