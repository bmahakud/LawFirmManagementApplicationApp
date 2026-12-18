import logging
from uuid import UUID

from django.db import DatabaseError

from .models import AuditLog


logger = logging.getLogger(__name__)
TRACKED_ROLES = ('admin', 'advocate', 'paralegal', 'client')
ACCOUNT_ACTIONS = {
    'login': 'Signed in',
    'logout': 'Signed out',
    'otp_verified': 'Verified a one-time code',
    'change_password': 'Changed password',
    'forgot_password_reset_success': 'Reset password',
    'switch_firm': 'Switched active firm',
}
AREAS = {
    'account': 'Account & access',
    'cases': 'Cases',
    'documents': 'Documents',
    'clients': 'Clients & leads',
    'calendar': 'Calendar',
    'billing': 'Billing',
    'firm': 'Firm & team',
}
RESOURCES = {
    'user': ('account', 'user profile'),
    'userinvitation': ('firm', 'invitation'),
    'firmjoinlink': ('firm', 'join link'),
    'branch': ('firm', 'branch'),
    'firm': ('firm', 'firm'),
    'case': ('cases', 'case'),
    'hearing': ('cases', 'hearing'),
    'casedraft': ('cases', 'draft'),
    'service-attempt': ('cases', 'service attempt'),
    'case-research': ('cases', 'case research'),
    'legal-notice': ('cases', 'legal notice'),
    'case-document-request': ('documents', 'document request'),
    'document-checklist': ('documents', 'document checklist'),
    'case-document-checklist': ('documents', 'checklist item'),
    'document': ('documents', 'document'),
    'template': ('documents', 'document template'),
    'filled-template': ('documents', 'filled template'),
    'court-form-template': ('documents', 'court form template'),
    'filled-court-form': ('documents', 'court form'),
    'case-signature': ('documents', 'case signature'),
    'personalized-template': ('documents', 'personalized template'),
    'draft-version': ('documents', 'draft version'),
    'client': ('clients', 'client'),
    'lead': ('clients', 'lead'),
    'calendarevent': ('calendar', 'calendar event'),
    'timeentry': ('billing', 'time entry'),
    'expense': ('billing', 'expense'),
    'invoice': ('billing', 'invoice'),
    'advocateinvoice': ('billing', 'advocate invoice'),
    'payment': ('billing', 'payment'),
    'trustaccount': ('billing', 'trust account'),
}
READ_ACTIONS = {
    'retrieve', 'pdf', 'download', 'download_pdf', 'download_master_pdf', 'docx_html',
    'client_cases', 'client_documents',
}
LIST_RESOURCES = {'case', 'hearing', 'calendarevent', 'client', 'lead', 'invoice', 'timeentry'}
ACTION_LABELS = {
    'create': 'Created',
    'update': 'Updated',
    'partial_update': 'Updated',
    'destroy': 'Deleted',
    'retrieve': 'Viewed',
    'pdf': 'Opened PDF',
    'download': 'Downloaded',
    'download_pdf': 'Downloaded PDF',
    'download_master_pdf': 'Downloaded master filing pack',
    'docx_html': 'Opened Word preview',
    'client_cases': 'Viewed client cases',
    'client_documents': 'Viewed client documents',
    'import_word': 'Imported Word file',
    'add_to_all_documents': 'Added to filing pack',
    'remove_from_all_documents': 'Removed from filing pack',
    'generate_merged_pdf': 'Generated master filing pack',
    'reorder_filing_pack': 'Reordered filing pack',
    'set_bookmark_group': 'Updated filing pack bookmarks',
    'move_to_other': 'Moved to Supporting Files',
    'copy_to_other': 'Copied to Supporting Files',
    'move_to_all': 'Moved to Case Filing Pack',
    'sign': 'Signed',
    'share_with_client': 'Shared with client',
}


def record_id(value):
    """Only persist record identifiers, never arbitrary request input."""
    if isinstance(value, int) and 0 < value < 10**20:
        return str(value)
    if isinstance(value, (str, UUID)):
        value = str(value)
        if value.isascii() and value.isdecimal() and len(value) <= 20:
            return value
        try:
            return str(UUID(value))
        except ValueError:
            pass
    return None


class ActivityAuditMiddleware:
    """Record successful firm work at the API boundary."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if 200 <= response.status_code < 300 and request.path_info.startswith('/api/'):
            self.record(request, response)
        return response

    def record(self, request, response):
        match = request.resolver_match
        if not match:
            return
        basename = getattr(match.func, 'initkwargs', {}).get('basename')
        resource = RESOURCES.get(basename)
        action = getattr(match.func, 'actions', {}).get(request.method.lower())
        if not resource or not action or action in ACCOUNT_ACTIONS:
            return
        if request.method == 'GET':
            if action not in READ_ACTIONS and not (action == 'list' and basename in LIST_RESOURCES):
                return
        elif request.method not in ('POST', 'PUT', 'PATCH', 'DELETE'):
            return

        user = getattr(request, 'user', None)
        if not user or not user.is_authenticated or not user.firm_id or user.user_type not in TRACKED_ROLES:
            return

        area, entity = resource
        verb = ACTION_LABELS.get(action, action.replace('_', ' ').capitalize())
        if action == 'list':
            description = f'Viewed list of {entity} records'
        elif action == 'create' and basename == 'document':
            description = 'Uploaded document'
        else:
            description = f'{verb} · {entity}' if action not in ('create', 'update', 'partial_update', 'destroy', 'retrieve') else f'{verb} {entity}'
        data = getattr(response, 'data', None)
        if isinstance(data, dict) and data.get('success') is False:
            return
        target = record_id(match.kwargs.get('pk'))
        if not target and action == 'create' and isinstance(data, dict):
            target = record_id(data.get('id'))

        try:
            AuditLog.objects.create(
                user=user,
                action=f'api_{action}'[:50],
                description=description,
                resource_type=area,
                resource_id=target,
            )
        except DatabaseError:
            logger.exception('Could not record firm activity for %s %s', basename, action)
