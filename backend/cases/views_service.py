from rest_framework import viewsets, permissions, status, filters
from rest_framework.decorators import action
from rest_framework.response import Response
from django.db.models import Q
from .models_service import ServiceAttempt
from .serializers_service import ServiceAttemptSerializer, ServiceAttemptListSerializer
from .models import Case
from .access import visible_cases, editable_cases, require_case_edit
from firms.permissions import IsSubscriptionActive


class ServiceAttemptViewSet(viewsets.ModelViewSet):
    """
    ViewSet for managing service attempts.
    
    Endpoints:
    - GET /api/service-attempts/ - List all service attempts
    - POST /api/service-attempts/ - Create new service attempt
    - GET /api/service-attempts/{id}/ - Get specific service attempt
    - PATCH /api/service-attempts/{id}/ - Update service attempt
    - DELETE /api/service-attempts/{id}/ - Delete service attempt
    - GET /api/service-attempts/by-case/?case_id=<uuid> - Get all attempts for a case
    - GET /api/service-attempts/pending/ - Get all pending service attempts
    """
    
    queryset = ServiceAttempt.objects.all()
    serializer_class = ServiceAttemptSerializer
    permission_classes = [permissions.IsAuthenticated, IsSubscriptionActive]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['served_to', 'served_by', 'address', 'remarks']
    ordering_fields = ['service_date', 'created_at', 'status']
    
    def get_queryset(self):
        """Filter service attempts based on user permissions"""
        user = self.request.user
        queryset = ServiceAttempt.objects.select_related('case', 'created_by')
        
        scope = visible_cases(user) if self.request.method in permissions.SAFE_METHODS else editable_cases(user)
        queryset = queryset.filter(case_id__in=scope)

        # Filter by status
        status_filter = self.request.query_params.get('status')
        if status_filter:
            queryset = queryset.filter(status=status_filter)
        
        # Filter by service type
        service_type = self.request.query_params.get('service_type')
        if service_type:
            queryset = queryset.filter(service_type=service_type)
        
        return queryset
    
    def get_serializer_class(self):
        """Use lightweight serializer for list view"""
        if self.action == 'list':
            return ServiceAttemptListSerializer
        return ServiceAttemptSerializer
    
    def perform_create(self, serializer):
        """Set created_by to current user"""
        require_case_edit(self.request.user, serializer.validated_data["case"])
        serializer.save(created_by=self.request.user)

    def perform_update(self, serializer):
        require_case_edit(self.request.user, serializer.validated_data.get("case", serializer.instance.case))
        serializer.save()
    
    @action(detail=False, methods=['get'], url_path='by-case')
    def by_case(self, request):
        """
        Get all service attempts for a specific case.
        
        GET /api/service-attempts/by-case/?case_id=<uuid>
        """
        case_id = request.query_params.get('case_id')
        
        if not case_id:
            return Response(
                {'error': 'case_id parameter is required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        from django.shortcuts import get_object_or_404
        case = get_object_or_404(visible_cases(request.user), pk=case_id)

        # Get service attempts
        attempts = ServiceAttempt.objects.filter(case=case).order_by('-service_date')
        serializer = ServiceAttemptSerializer(attempts, many=True)
        
        return Response({
            'case_id': str(case.id),
            'case_number': case.case_number,
            'case_title': case.case_title,
            'total_attempts': attempts.count(),
            'service_attempts': serializer.data
        })
    
    @action(detail=False, methods=['get'])
    def pending(self, request):
        """
        Get all pending service attempts (status=pending or next_attempt_date is today/past).
        
        GET /api/service-attempts/pending/
        """
        from django.utils import timezone
        today = timezone.now().date()
        
        queryset = self.get_queryset()
        
        # Pending status OR next attempt date is due
        pending_attempts = queryset.filter(
            Q(status='pending') |
            Q(status__in=['unserved', 'returned'], next_attempt_date__lte=today)
        ).order_by('next_attempt_date', 'service_date')
        
        serializer = ServiceAttemptSerializer(pending_attempts, many=True)
        
        return Response({
            'count': pending_attempts.count(),
            'pending_attempts': serializer.data
        })
    
    @action(detail=False, methods=['get'])
    def statistics(self, request):
        """
        Get service attempt statistics.
        
        GET /api/service-attempts/statistics/
        """
        queryset = self.get_queryset()
        
        total = queryset.count()
        served = queryset.filter(status='served').count()
        pending = queryset.filter(status='pending').count()
        unserved = queryset.filter(status__in=['unserved', 'returned', 'refused']).count()
        
        # Success rate
        success_rate = (served / total * 100) if total > 0 else 0
        
        # By service method
        by_method = {}
        for method_code, method_label in ServiceAttempt.SERVICE_METHOD_CHOICES:
            count = queryset.filter(service_method=method_code).count()
            if count > 0:
                by_method[method_label] = count
        
        # By service type
        by_type = {}
        for type_code, type_label in ServiceAttempt.SERVICE_TYPE_CHOICES:
            count = queryset.filter(service_type=type_code).count()
            if count > 0:
                by_type[type_label] = count
        
        return Response({
            'total_attempts': total,
            'served': served,
            'pending': pending,
            'unserved': unserved,
            'success_rate': round(success_rate, 2),
            'by_service_method': by_method,
            'by_service_type': by_type
        })
