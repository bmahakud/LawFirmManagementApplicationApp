from collections import Counter

from django.db.models import Case, Exists, F, OuterRef, Q, Subquery, Value, When
from django.db.models.functions import Coalesce
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from rest_framework import generics, viewsets, permissions
from rest_framework.exceptions import PermissionDenied
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import CustomUser, UserFirmRole
from clients.models import Client
from .middleware import ACCOUNT_ACTIONS, AREAS, TRACKED_ROLES
from .models import AuditLog
from .serializers import AuditLogSerializer, FirmActivityFilterSerializer, FirmActivitySerializer


class CanReadAuditLogs(permissions.BasePermission):
    message = 'Only the law firm Super Admin can view its audit logs.'

    def has_permission(self, request, view):
        user = request.user
        return user.is_authenticated and (
            user.user_type == 'platform_owner'
            or (user.user_type == 'super_admin' and bool(user.firm_id))
        )


class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = AuditLog.objects.all()
    serializer_class = AuditLogSerializer
    permission_classes = [CanReadAuditLogs]
    
    def get_queryset(self):
        user = self.request.user
        queryset = AuditLog.objects.select_related('user')
        
        if user.user_type == 'platform_owner':
            pass # Keep all
        elif user.user_type == 'super_admin' and user.firm_id:
            queryset = queryset.filter(firm_id=user.firm_id)
        else:
            queryset = queryset.none()
            
        if user.user_type not in ('super_admin', 'platform_owner'):
            queryset = queryset.exclude(action__startswith='api_')

        # Filtering
        action_filter = self.request.query_params.get('action')
        resource_filter = self.request.query_params.get('resource_type')
        if action_filter:
            queryset = queryset.filter(action=action_filter)
        if resource_filter:
            queryset = queryset.filter(resource_type=resource_filter)
            
        return queryset
    
    def get_object(self):
        pk = self.kwargs.get('pk')
        try:
            obj = AuditLog.objects.get(pk=pk)
        except AuditLog.DoesNotExist:
            from django.http import Http404
            raise Http404
        if not self.get_queryset().filter(pk=pk).exists():
            raise PermissionDenied("You do not have permission to access this resource.")
        return obj


class IsFirmSuperAdmin(permissions.BasePermission):
    def has_permission(self, request, view):
        user = request.user
        return user.is_authenticated and user.user_type == 'super_admin' and bool(user.firm_id)


class FirmActivityPagination(PageNumberPagination):
    page_size_query_param = 'page_size'
    max_page_size = 50

    def get_paginated_response(self, data):
        response = super().get_paginated_response(data)
        response.data['total_pages'] = self.page.paginator.num_pages
        return response


@method_decorator(never_cache, name='dispatch')
class FirmActivityView(generics.ListAPIView):
    permission_classes = [IsFirmSuperAdmin]
    serializer_class = FirmActivitySerializer
    pagination_class = FirmActivityPagination
    filter_backends = []

    def get_queryset(self):
        filters = FirmActivityFilterSerializer(data=self.request.query_params)
        filters.is_valid(raise_exception=True)
        values = filters.validated_data
        queryset = AuditLog.objects.filter(
            Q(action__startswith='api_', resource_type__in=AREAS) | Q(action__in=ACCOUNT_ACTIONS),
            firm_id=self.request.user.firm_id,
            actor_role__in=TRACKED_ROLES,
        )
        if values.get('role'):
            queryset = queryset.filter(actor_role=values['role'])
        if values.get('person'):
            queryset = queryset.filter(user_id=values['person'])
        if values.get('area') == 'account':
            queryset = queryset.filter(Q(resource_type='account') | Q(action__in=ACCOUNT_ACTIONS))
        elif values.get('area'):
            queryset = queryset.filter(resource_type=values['area']).exclude(action__in=ACCOUNT_ACTIONS)
        if values.get('since'):
            queryset = queryset.filter(created_at__gte=values['since'])
        if values.get('until'):
            queryset = queryset.filter(created_at__lt=values['until'])
        if query := values.get('q'):
            matching_actions = [action for action, label in ACCOUNT_ACTIONS.items() if query.casefold() in label.casefold()]
            queryset = queryset.filter(
                Q(actor_name__icontains=query) | Q(resource_id__icontains=query)
                | Q(action__in=matching_actions)
                | (Q(action__startswith='api_') & Q(description__icontains=query)),
            )
        return queryset.order_by('-created_at', '-id')


@method_decorator(never_cache, name='dispatch')
class FirmActivityPeopleView(APIView):
    permission_classes = [IsFirmSuperAdmin]

    def get(self, request):
        firm_id = request.user.firm_id
        membership = UserFirmRole.objects.filter(firm_id=firm_id, user_id=OuterRef('pk'))
        client_profile = Client.objects.filter(firm_id=firm_id, user_account_id=OuterRef('pk'))
        people = (
            CustomUser.objects.filter(Q(firm_id=firm_id) | Exists(membership) | Exists(client_profile))
            .annotate(firm_role=Coalesce(
                Subquery(membership.values('user_type')[:1]),
                Case(
                    When(firm_id=firm_id, then=F('user_type')),
                    When(Exists(client_profile), then=Value('client')),
                    default=Value(''),
                ),
            ))
            .filter(firm_role__in=TRACKED_ROLES)
            .only('id', 'first_name', 'last_name', 'username')
            .order_by()
        )
        entries = [
            {
                'id': str(person.id),
                'name': person.get_full_name() or person.username,
                'role': person.firm_role,
                'username': person.username,
            }
            for person in people
        ]
        names = Counter((entry['role'], entry['name'].casefold()) for entry in entries)
        for entry in entries:
            username = entry.pop('username')
            if names[entry['role'], entry['name'].casefold()] > 1:
                entry['name'] = f"{entry['name']} ({username})"

        return Response(sorted(entries, key=lambda entry: (entry['name'].casefold(), entry['id'])))
