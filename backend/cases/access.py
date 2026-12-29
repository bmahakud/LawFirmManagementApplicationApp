"""Case ownership and permissions shared by the case and drafting APIs."""
from django.db.models import Exists, OuterRef, Q
from rest_framework.exceptions import PermissionDenied

from accounts.models import AdvocateParalegalAssignment, UserFirmRole
from .models import Case


def owner_filter(user):
    """Legacy rows without recorded creators retain their advocate ownership."""
    return Q(created_by=user) | Q(
        created_by__isnull=True, creator_role='', solo_advocate=user,
    ) | Q(created_by__isnull=True, creator_role='', solo_advocate__isnull=True, assigned_advocate=user)


def owned_cases(user):
    if user.user_type not in ('advocate', 'admin', 'super_admin'):
        return Case.objects.none()
    memberships = UserFirmRole.objects.filter(user=user, firm_id=user.firm_id)
    if user.firm_id and memberships.exists() and not memberships.filter(is_active=True, user_type=user.user_type).exists():
        return Case.objects.none()
    return Case.objects.filter(firm_id=user.firm_id).filter(owner_filter(user))


def default_cases(user):
    """Hierarchical access for staff; only explicitly shared cases reach clients."""
    owned = owned_cases(user)
    if not user.firm_id:
        if user.user_type == 'paralegal':
            owners = AdvocateParalegalAssignment.objects.filter(paralegal=user, firm__isnull=True, is_active=True).values('advocate_id')
            return Case.objects.filter(firm__isnull=True, solo_advocate_id__in=owners, assigned_paralegal=user).filter(Q(creator_role='advocate') | Q(creator_role='', created_by__isnull=True))
        return owned
    memberships = UserFirmRole.objects.filter(user=user, firm_id=user.firm_id)
    if memberships.exists() and not memberships.filter(is_active=True, user_type=user.user_type).exists():
        return owned
    firm = Case.objects.filter(firm_id=user.firm_id)
    advocate_created = Q(creator_role='advocate') | Q(creator_role='', created_by__isnull=True, assigned_advocate__isnull=False)
    if user.user_type == 'super_admin':
        return firm.filter(owner_filter(user) | advocate_created | Q(creator_role='admin'))
    if user.user_type == 'admin':
        branch_id = memberships.filter(is_active=True, user_type='admin').values_list('branch_id', flat=True).first()
        if branch_id:
            # Branch access follows the creator's active advocate membership.
            advocates = UserFirmRole.objects.filter(firm_id=user.firm_id, branch_id=branch_id, is_active=True, user_type='advocate').values('user_id')
            in_branch = Q(created_by_id__in=advocates) | Q(created_by__isnull=True, assigned_advocate_id__in=advocates)
            return firm.filter(owner_filter(user) | (advocate_created & in_branch))
    if user.user_type == 'paralegal':
        return firm.filter(advocate_created, assigned_paralegal=user)
    return owned


def granted_cases(user, levels=('view', 'comment', 'edit')):
    from documents.models_annotation_shares import PdfAnnotationRecipient
    # An explicit grant can follow a user with an active membership in the case's firm.
    # Revoked firm membership and unrelated clients cannot use old grants.
    memberships = UserFirmRole.objects.filter(user=user, is_active=True).exclude(user_type='client')
    eligible = Q(client__user_account=user) | Q(firm_id__in=memberships.values('firm_id'))
    if user.firm_id and user.user_type != 'client' and not UserFirmRole.objects.filter(user=user, firm_id=user.firm_id).exists():
        eligible |= Q(firm_id=user.firm_id)
    if user.user_type == 'advocate':
        eligible |= Q(firm__isnull=True, assigned_advocate=user)
    if user.user_type == 'paralegal':
        owners = AdvocateParalegalAssignment.objects.filter(paralegal=user, firm__isnull=True, is_active=True).values('advocate_id')
        eligible |= Q(firm__isnull=True, solo_advocate_id__in=owners, assigned_paralegal=user)
    grants = PdfAnnotationRecipient.objects.filter(share__case_id=OuterRef('pk'), share__case_access_authorized=True, user=user, access__in=levels)
    return Case.objects.filter(eligible).annotate(has_case_grant=Exists(grants)).filter(has_case_grant=True)


def assigned_cases(user):
    """An active assigned advocate can edit; ownership and sharing control stay with the creator."""
    if user.user_type != 'advocate':
        return Case.objects.none()
    memberships = UserFirmRole.objects.filter(user=user, firm_id=user.firm_id)
    if memberships.exists() and not memberships.filter(is_active=True, user_type='advocate').exists():
        return Case.objects.none()
    return Case.objects.filter(firm_id=user.firm_id, assigned_advocate=user)


def visible_cases(user):
    return Case.objects.filter(Q(pk__in=default_cases(user)) | Q(pk__in=assigned_cases(user)) | Q(pk__in=granted_cases(user)))


def editable_cases(user):
    return Case.objects.filter(Q(pk__in=owned_cases(user)) | Q(pk__in=assigned_cases(user)) | Q(pk__in=granted_cases(user, ('edit',))))


def default_case_access(user, case):
    """Permissions supplied by ownership, assignment or hierarchy, without sharing grants."""
    if owned_cases(user).filter(pk=case.pk).exists():
        return 'manage'
    if assigned_cases(user).filter(pk=case.pk).exists():
        return 'edit'
    if default_cases(user).filter(pk=case.pk).exists():
        return 'view'
    return None


def case_access(user, case):
    default = default_case_access(user, case)
    if default in ('manage', 'edit'):
        return default
    for role in ('edit', 'comment', 'view'):
        if granted_cases(user, (role,)).filter(pk=case.pk).exists():
            return role
    return default


def require_case_edit(user, case):
    if not editable_cases(user).filter(pk=case.pk).exists():
        raise PermissionDenied('You need edit access to modify this case.')
