"""Canonical identities shared by manual and imported case writes."""
from .parser import normalize_cnr


class CaseIdentityConflict(Exception):
    pass


def identity_key(case):
    try:
        cnr = normalize_cnr(case.cnr_number)
    except ValueError:
        return None
    if case.firm_id:
        return {'firm_id': case.firm_id, 'solo_owner_id': None, 'cnr': cnr}
    if case.solo_advocate_id:
        return {'firm_id': None, 'solo_owner_id': case.solo_advocate_id, 'cnr': cnr}
    return None


def claim_case_identity(case, old_key=None):
    from .models import CaseCourtIdentity
    key = identity_key(case)
    # Historical collisions can still receive unrelated edits. They remain
    # reserved and cannot accept a new case until explicitly reconciled.
    if old_key and old_key == key:
        return
    CaseCourtIdentity.objects.filter(case=case).exclude(**(key or {'pk': None})).delete()
    if key:
        claim, _ = CaseCourtIdentity.objects.get_or_create(**key, defaults={'case': case})
        if claim.case_id != case.pk:
            raise CaseIdentityConflict('A case with this CNR already exists in this scope.')
