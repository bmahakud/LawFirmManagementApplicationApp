"""CRM assignment scope shared by validation, listing and conversion."""
from django.db.models import Q
from rest_framework.exceptions import PermissionDenied
from accounts.models import CustomUser, UserFirmRole


def lead_assignees(user):
    if user.user_type not in ('super_admin', 'admin', 'advocate'):
        return CustomUser.objects.none()
    if user.firm_id:
        memberships = UserFirmRole.objects.filter(user=user, firm_id=user.firm_id)
        if memberships.exists() and not memberships.filter(is_active=True, user_type=user.user_type).exists():
            return CustomUser.objects.none()
    if not user.firm_id and user.user_type != 'advocate':
        return CustomUser.objects.none()
    if user.user_type == 'advocate':
        return CustomUser.objects.filter(pk=user.pk)
    members = UserFirmRole.objects.filter(firm_id=user.firm_id, is_active=True, user_type='advocate').filter(Q(branch__isnull=True) | Q(branch__is_active=True))
    if user.user_type == 'admin':
        branches = UserFirmRole.objects.filter(user=user, firm_id=user.firm_id, is_active=True, user_type='admin', branch__isnull=False).values('branch_id')
        members = members.filter(branch_id__in=branches)
        advocates = Q(pk__in=members.values('user_id'))
    else:
        advocates = Q(pk__in=members.values('user_id')) | (Q(firm_id=user.firm_id, user_type='advocate') & ~Q(pk__in=UserFirmRole.objects.filter(firm_id=user.firm_id).values('user_id')))
    return CustomUser.objects.filter(Q(pk=user.pk) | advocates, is_active=True).distinct()


def validate_lead_assignment(user, assignee, client=None):
    if assignee is None or not lead_assignees(user).filter(pk=assignee.pk).exists():
        raise PermissionDenied('Choose yourself or an advocate within your authorized firm and branch.')
    if client:
        if client.firm_id != user.firm_id:
            raise PermissionDenied('The client must belong to your active firm.')
        if not user.firm_id and client.assigned_advocate_id != user.pk:
            raise PermissionDenied('The client is outside your authorized scope.')
        if user.user_type == 'admin' and client.assigned_advocate_id not in lead_assignees(user).values_list('pk', flat=True):
            raise PermissionDenied('The client must belong to your branch.')
    return assignee
