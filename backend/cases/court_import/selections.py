"""A single selection policy for both dropdowns and transactional confirmation."""
from django.db.models import Q
from django.db import connection
from rest_framework.exceptions import ValidationError
from accounts.models import CustomUser, UserFirmRole, AdvocateParalegalAssignment
from clients.models import Client
from firms.models import Branch


def selection_querysets(user, branch_id=None):
    if user.firm_id:
        memberships = UserFirmRole.objects.filter(firm_id=user.firm_id, is_active=True, user__is_active=True).filter(
            Q(branch__isnull=True) | Q(branch__firm_id=user.firm_id, branch__is_active=True))
        branches = Branch.objects.filter(firm_id=user.firm_id, is_active=True)
        if user.user_type != 'super_admin':
            membership = memberships.filter(user=user, user_type=user.user_type).first()
            branch_id = membership.branch_id if membership else None
            branches = branches.filter(pk=branch_id)
        elif branch_id:
            if not branches.filter(pk=branch_id).exists():
                raise ValidationError({'branch_id': 'Select an active branch in your firm.'})
        if branch_id or user.user_type != 'super_admin':
            memberships = memberships.filter(branch_id=branch_id)
        advocates = CustomUser.objects.filter(firm_id=user.firm_id, is_active=True, user_type='advocate',
                                              pk__in=memberships.filter(user_type='advocate').values('user_id'))
        paralegals = CustomUser.objects.filter(firm_id=user.firm_id, is_active=True, user_type='paralegal',
                                               pk__in=memberships.filter(user_type='paralegal').values('user_id'))
        clients = Client.objects.filter(firm_id=user.firm_id)
        if user.user_type == 'admin' or branch_id:
            clients = clients.filter(Q(user_account_id__in=memberships.filter(user_type='client').values('user_id')) |
                                     Q(assigned_advocate_id__in=advocates.values('pk')))
        if user.user_type == 'advocate':
            advocates = advocates.filter(pk=user.pk)
            clients = clients.filter(assigned_advocate=user)
            paralegals = paralegals.filter(pk__in=AdvocateParalegalAssignment.objects.filter(
                advocate=user, firm_id=user.firm_id, is_active=True).values('paralegal_id'))
    else:
        branch_id = None
        branches = Branch.objects.none()
        advocates = CustomUser.objects.filter(pk=user.pk, is_active=True, user_type='advocate', firm__isnull=True)
        clients = Client.objects.filter(firm__isnull=True, assigned_advocate=user)
        paralegals = CustomUser.objects.filter(is_active=True, user_type='paralegal', firm__isnull=True,
            pk__in=AdvocateParalegalAssignment.objects.filter(advocate=user, firm__isnull=True, is_active=True).values('paralegal_id'))
    return {'clients': clients.distinct(), 'advocates': advocates.distinct(),
            'paralegals': paralegals.distinct(), 'branches': branches, 'branch_id': branch_id}


def validate_selections(user, data):
    requested = data['branch_id']
    pools = selection_querysets(user, requested)
    effective = pools['branch_id']
    if user.user_type != 'super_admin' and requested and requested != effective:
        raise ValidationError({'branch_id': 'You may import only into your current branch context.'})
    if not user.firm_id and requested:
        raise ValidationError({'branch_id': 'Solo cases cannot be assigned a firm branch.'})
    branch = pools['branches'].select_for_update(no_key=connection.vendor == 'postgresql').filter(pk=effective).first() if effective else None
    if effective and branch is None:
        raise ValidationError({'branch_id': 'The associated branch is inactive or unavailable.'})
    client = pools['clients'].filter(pk=data['client_id']).first()
    if data['client_id'] and not client:
        raise ValidationError({'client_id': 'Select an existing client in your authorized scope.'})
    advocate_id = data['assigned_advocate_id'] or (user.pk if user.user_type == 'advocate' else None)
    advocate = pools['advocates'].filter(pk=advocate_id).first() if advocate_id else None
    if advocate_id and not advocate:
        raise ValidationError({'assigned_advocate_id': 'Select an active advocate in your authorized scope.'})
    paralegal = pools['paralegals'].filter(pk=data['assigned_paralegal_id']).first() if data['assigned_paralegal_id'] else None
    if data['assigned_paralegal_id'] and not paralegal:
        raise ValidationError({'assigned_paralegal_id': 'Select an active paralegal in your authorized scope.'})
    # Lock selected rows inside the caller's transaction and recheck mutable ownership.
    locked_client = Client.objects.select_for_update(no_key=connection.vendor == 'postgresql').get(pk=client.pk) if client else None
    if locked_client and (locked_client.firm_id != user.firm_id or not pools['clients'].filter(pk=client.pk).exists()):
        raise ValidationError({'client_id': 'Client scope changed. Reload the selections.'})
    for selected in sorted([x for x in [advocate, paralegal] if x], key=lambda x: str(x.pk)):
        CustomUser.objects.select_for_update(no_key=connection.vendor == 'postgresql').get(pk=selected.pk)
        list(UserFirmRole.objects.select_for_update().filter(user=selected, firm_id=user.firm_id))
    if advocate and not pools['advocates'].filter(pk=advocate.pk).exists():
        raise ValidationError({'assigned_advocate_id': 'Advocate access changed. Reload the selections.'})
    if paralegal and not pools['paralegals'].filter(pk=paralegal.pk).exists():
        raise ValidationError({'assigned_paralegal_id': 'Paralegal access changed. Reload the selections.'})
    return {'client': locked_client, 'assigned_advocate': advocate, 'assigned_paralegal': paralegal, 'branch': branch}
