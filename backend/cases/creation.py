"""Shared existing CaseViewSet creation policy; no external I/O."""
from django.db import transaction
from rest_framework.exceptions import PermissionDenied, ValidationError
from accounts.models import UserFirmRole
from .models import CaseActivity


@transaction.atomic
def create_case_for_user(user, serializer):
    if user.user_type not in ['advocate', 'admin', 'super_admin', 'platform_owner']:
        raise PermissionDenied('You do not have permission to create cases.')
    if user.user_type == 'advocate' and not user.firm:
        case = serializer.save(firm=None, branch=None, solo_advocate=user, assigned_advocate=user, created_by=user, creator_role=user.user_type)
    else:
        if not user.firm:
            raise ValidationError({'firm': 'You must belong to a law firm to create cases.'})
        advocate = serializer.validated_data.get('assigned_advocate')
        branch = serializer.validated_data.get('branch')
        if advocate and advocate.firm != user.firm:
            raise ValidationError({'assigned_advocate': 'Assigned advocate must belong to the same law firm.'})
        if user.user_type in ('admin', 'advocate'):
            role = UserFirmRole.objects.filter(user=user, firm=user.firm, is_active=True).first()
            if role and role.branch:
                branch = role.branch
        if branch and branch.firm_id != user.firm_id:
            raise ValidationError({'branch': 'Branch must belong to the same law firm.'})
        case = serializer.save(firm=user.firm, branch=branch, solo_advocate=None, created_by=user, creator_role=user.user_type)
    client, advocate = case.client, case.assigned_advocate
    if advocate and client and not client.assigned_advocate:
        client.assigned_advocate = advocate
        client.save()
    CaseActivity.objects.create(case=case, performed_by=user, activity_type='case_created',
                                description=f'Case created by {user.get_full_name()} ({user.get_user_type_display()})')
    return case
