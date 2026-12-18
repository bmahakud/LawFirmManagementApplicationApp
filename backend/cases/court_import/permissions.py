from rest_framework.permissions import BasePermission
from accounts.models import UserFirmRole


class CanPreviewCourtImport(BasePermission):
    message = 'An active firm owner, admin or advocate context is required.'

    def has_permission(self, request, view):
        user = request.user
        if not user.is_authenticated or not user.is_active:
            return False
        if user.user_type not in {'super_admin', 'admin', 'advocate'}:
            return False
        request.court_import_branch_id = None
        if not user.firm_id:
            return user.user_type == 'advocate'
        membership = UserFirmRole.objects.filter(
            user=user, firm_id=user.firm_id, user_type=user.user_type, is_active=True,
        ).select_related('branch').first()
        if not membership:
            return False
        if membership.branch and membership.branch.firm_id != user.firm_id:
            return False
        # Firm owners act across their firm; other users keep their branch context.
        if user.user_type != 'super_admin':
            request.court_import_branch_id = membership.branch_id
        return True
