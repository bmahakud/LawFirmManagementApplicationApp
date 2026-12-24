"""Imported-case representation and assignment policy. No provider calls."""
from django.db import transaction
from django.db.models import Q
from rest_framework.exceptions import PermissionDenied, ValidationError

from accounts.models import CustomUser, UserFirmRole, AdvocateParalegalAssignment
from clients.models import Client
from firms.models import Firm, Branch
from cases.models import Case
from cases.access import require_case_edit
from .models import CaseCourtProvenance
from .permissions import CanPreviewCourtImport
from .confirmation import fingerprint


def normalized(value):
    return ' '.join((value or '').split()).casefold()


def source_for(case):
    provenance = case.court_import_provenance
    return provenance.latest_court_fields or provenance.original_court_fields


def context_check(request, case):
    if not CanPreviewCourtImport().has_permission(request, None) or case.firm_id != request.user.firm_id:
        raise PermissionDenied('An active case and firm context is required.')
    membership = UserFirmRole.objects.filter(user=request.user, firm_id=request.user.firm_id,
        user_type=request.user.user_type, is_active=True).select_related('branch').first() if request.user.firm_id else None
    if membership and membership.branch and not membership.branch.is_active:
        raise PermissionDenied('Your assigned branch is inactive.')
    require_case_edit(request.user, case)
    if not case.court_imported:
        raise ValidationError({'detail': 'This operation is for imported cases only.'})


def assignment_options(user, advocate_id=None, branch_id=None):
    memberships = UserFirmRole.objects.filter(firm_id=user.firm_id, is_active=True, user__is_active=True).filter(
        Q(branch__isnull=True) | Q(branch__is_active=True, branch__firm_id=user.firm_id))
    branches = Branch.objects.filter(firm_id=user.firm_id, is_active=True) if user.firm_id else Branch.objects.none()
    actor = memberships.filter(user=user, user_type=user.user_type).first() if user.firm_id else None
    if user.user_type != 'super_admin':
        branches = branches.filter(pk=actor.branch_id if actor else None)
        memberships = memberships.filter(branch_id=actor.branch_id if actor else None)
    eligible = memberships.filter(user_type='advocate').values('user_id')
    advocates = CustomUser.objects.filter(pk__in=eligible, is_active=True)
    if user.user_type == 'advocate':
        advocates = CustomUser.objects.filter(pk=user.pk, is_active=True)
    elif (user.bar_council_registration or '').strip():
        advocates = CustomUser.objects.filter(Q(pk__in=eligible) | Q(pk=user.pk), is_active=True)
    if advocate_id and not advocates.filter(pk=advocate_id).exists():
        raise ValidationError({'assigned_advocate': 'Select an eligible advocate in your authorized scope.'})
    if user.user_type == 'advocate':
        if advocate_id and str(advocate_id) != str(user.pk):
            raise ValidationError({'assigned_advocate': 'Advocates must assign themselves.'})
        advocate_id = user.pk
    selected = advocates.filter(pk=advocate_id).first() if advocate_id else None
    assigned_branches = list(memberships.filter(user=selected, branch__isnull=False).values_list('branch_id', flat=True)) if selected else []
    if assigned_branches:
        branches = branches.filter(pk__in=assigned_branches)
    ids = list(branches.values_list('pk', flat=True))
    effective = ids[0] if len(ids) == 1 else branch_id
    if effective and effective not in ids:
        raise ValidationError({'branch': 'Select a permitted branch for this advocate.'})
    if branch_id and branch_id not in ids:
        raise ValidationError({'branch': 'The selected branch is incompatible with this advocate.'})
    team = memberships.filter(user_type='paralegal', branch_id=effective)
    paralegals = CustomUser.objects.filter(pk__in=team.values('user_id'), is_active=True)
    if user.user_type == 'advocate':
        paralegals = CustomUser.objects.filter(is_active=True, pk__in=AdvocateParalegalAssignment.objects.filter(
            advocate=user, firm_id=user.firm_id, is_active=True).values('paralegal_id'))
        if user.firm_id:
            paralegals = paralegals.filter(pk__in=team.values('user_id'))
    return advocates, branches, paralegals, selected, effective


def client_pool(user, advocate, branch):
    pool = Client.objects.filter(firm_id=user.firm_id)
    if user.user_type == 'super_admin':
        return pool
    if not user.firm_id or user.user_type == 'advocate':
        return pool.filter(assigned_advocate=user)
    if user.user_type == 'admin' or branch:
        members = UserFirmRole.objects.filter(firm_id=user.firm_id, branch_id=branch, is_active=True)
        return pool.filter(Q(assigned_advocate_id__in=members.values('user_id')) | Q(user_account_id__in=members.filter(user_type='client').values('user_id')))
    return pool


def edit_options(request, case, advocate_id=None, branch_id=None):
    context_check(request, case)
    advocates, branches, team, advocate, branch = assignment_options(request.user, advocate_id, branch_id)
    source = source_for(case)
    parties = []
    pool = list(client_pool(request.user, advocate, branch))
    for side, key in [('petitioner', 'petitioners'), ('respondent', 'respondents')]:
        for index, name in enumerate(source.get('parties', {}).get(key) or []):
            parties.append({'side': side, 'index': index, 'name': name,
                            'clients': [{'id': str(row.pk), 'label': row.get_full_name().strip()} for row in pool if normalized(row.get_full_name()) == normalized(name)]})
    def rows(query):
        return [{'id': str(row.pk), 'label': row.get_full_name().strip() or row.email or row.get_username()} for row in query]
    representation = case.court_import_provenance.refresh_metadata.get('representation')
    if representation:
        matches = [row for row in parties if row['side'] == representation.get('side') and
                   normalized(row['name']) == normalized(representation.get('full_name'))]
        representation = {'side': matches[0]['side'], 'index': matches[0]['index']} if len(matches) == 1 else None
    if not representation and case.client_id and case.representing:
        candidates = [row for row in parties if row['side'] == case.representing and
                      normalized(row['name']) == normalized(case.client.get_full_name())]
        if len(candidates) == 1:
            representation = {'side': candidates[0]['side'], 'index': candidates[0]['index']}
    from .mapping import compatible_fields
    return {'source_version': fingerprint(source), 'parties': parties,
            'opposing': source.get('parties', {}), 'advocates': rows(advocates), 'paralegals': rows(team),
            'branches': [{'id': str(row.pk), 'label': row.branch_name} for row in branches],
            'advocate_locked': request.user.user_type == 'advocate',
            'advocate_id': str(advocate.pk) if advocate else None, 'branch_id': str(branch) if branch else None,
            'representation': representation,
            'mapping_issues': compatible_fields(source)[1]}


@transaction.atomic
def update_imported_case(request, instance, data):
    # A common tenant lock serializes same-party client creation across different
    # cases; locking just the case cannot prevent duplicate clients.
    allowed_fields = {'represented_party', 'client', 'assigned_advocate', 'assigned_paralegal', 'branch',
                      'advocate_ref_no', 'priority', 'description'}
    if set(data) - allowed_fields:
        raise ValidationError({'detail': 'Use the representation dialog only for client, assignment and internal case information.'})
    user = request.user
    if user.firm_id:
        Firm.objects.select_for_update().get(pk=user.firm_id)
    else:
        CustomUser.objects.select_for_update().get(pk=user.pk)
    case = Case.objects.select_for_update().get(pk=instance.pk)
    context_check(request, case)
    provenance = CaseCourtProvenance.objects.select_for_update().get(case=case)
    party = data.pop('represented_party', None)
    if party is None:
        raise ValidationError({'represented_party': 'Select the imported party you represent.'})
    source = source_for(case)
    if party.get('source_version') != fingerprint(source):
        raise ValidationError({'represented_party': 'Court information changed. Reload this dialog and review the party.'})
    side, index = party.get('side'), party.get('index')
    if side not in ('petitioner', 'respondent') or not isinstance(index, int) or isinstance(index, bool) or index < 0:
        raise ValidationError({'represented_party': 'Select a valid imported party.'})
    names = source.get('parties', {}).get('petitioners' if side == 'petitioner' else 'respondents') or []
    if index >= len(names):
        raise ValidationError({'represented_party': 'This party is not in the imported record.'})
    name = ' '.join(names[index].split())
    if not name or len(name) > 200:
        raise ValidationError({'represented_party': 'This party name needs review in Client Management before it can be linked.'})
    def identity(key):
        obj = data.get(key, getattr(case, key))
        return obj.pk if obj else None
    # Membership rows are locked before deriving mutable assignment permissions.
    list(UserFirmRole.objects.select_for_update().filter(firm_id=user.firm_id))
    advocates, branches, team, advocate, branch = assignment_options(user, identity('assigned_advocate'), identity('branch'))
    paralegal_id = identity('assigned_paralegal')
    paralegal = team.filter(pk=paralegal_id).first() if paralegal_id else None
    if paralegal_id and paralegal is None:
        raise ValidationError({'assigned_paralegal': 'Select a team member in your authorized branch and role scope.'})
    scope = Client.objects.filter(firm_id=user.firm_id)
    if not user.firm_id:
        scope = scope.filter(assigned_advocate=user)
    matches = [row for row in scope.select_for_update() if normalized(row.get_full_name()) == normalized(name)]
    allowed = set(client_pool(user, advocate, branch).values_list('pk', flat=True))
    supplied_client = data.get('client')
    if supplied_client:
        matches = [row for row in matches if row.pk == supplied_client.pk]
        if not matches:
            raise ValidationError({'client': 'The selected client must match the imported party in your authorized scope.'})
    if any(row.pk not in allowed for row in matches):
        raise ValidationError({'client': 'An existing client needs authorized review before linking this party.'})
    if len(matches) > 1:
        raise ValidationError({'client': 'Multiple matching clients exist. Select the correct existing client.'})
    client = matches[0] if matches else None
    if client is None:
        # Split only at word boundaries; retain the complete source name exactly.
        split = name.rfind(' ', 0, 101) if len(name) > 100 else len(name)
        if split < 1 or len(name[split:].strip()) > 100:
            raise ValidationError({'represented_party': 'This party name needs review in Client Management.'})
        client = Client.objects.create(firm_id=user.firm_id, first_name=name[:split], last_name=name[split:].strip(),
                                       email='', phone_number='', address='', assigned_advocate=advocate)
    counsel_key = 'respondent_advocates' if side == 'petitioner' else 'petitioner_advocates'
    counsel = '; '.join(source.get('parties', {}).get(counsel_key) or [])
    data.update(client=client, representing=side, assigned_advocate=advocate,
                assigned_paralegal=paralegal, branch_id=branch)
    data.pop('branch', None)
    previous = provenance.refresh_metadata.get('representation') or {}
    same_party = previous.get('side') == side and normalized(previous.get('full_name')) == normalized(name)
    if counsel and len(counsel) <= 255 and (not same_party or not case.opposing_counsel):
        data['opposing_counsel'] = counsel
    for key, value in data.items():
        setattr(case, key, value)
    case.save()
    provenance.refresh_metadata = {**provenance.refresh_metadata, 'representation': {
        'side': side, 'index': index, 'full_name': name, 'client_id': str(client.pk), 'source_version': fingerprint(source)}}
    provenance.save(update_fields=['refresh_metadata'])
    # source_for() may have cached a different provenance instance on the Case.
    # Return current metadata so the UI can enable full editing immediately.
    case._state.fields_cache.pop('court_import_provenance', None)
    return case
