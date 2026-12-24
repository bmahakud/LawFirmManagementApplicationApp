from datetime import timedelta
import uuid

from django.conf import settings
from django.db import transaction, connection, OperationalError
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import JSONParser
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.exceptions import PermissionDenied

from firms.permissions import IsSubscriptionActive
from cases.models import Case
from .models import CourtImportSession
from .parser import normalize_cnr, preview_case_text
from .permissions import CanPreviewCourtImport
from .providers import ManualCourtProvider, ProviderUnavailable, get_provider
from .ecourtsindia import ECourtsIndiaError
from .serializers import CaptureSerializer, ConfirmSerializer, RefreshSerializer, EmptySerializer, ProviderCaptureSerializer, ProviderResultSerializer, SearchSerializer
from .confirmation import create_imported_case, fingerprint, ImportConflict, preview_blockers
from .selections import selection_querysets
from .refresh import authorized_case, revision, refresh_preview, apply_refresh


class CourtImportThrottle(UserRateThrottle):
    scope = 'court_import'

    def get_rate(self):
        return getattr(settings, 'COURT_IMPORT_RATE', '30/min')


class CourtImportViewSet(viewsets.GenericViewSet):
    """Reviewed import sessions. No generic model create/update/destroy actions."""
    permission_classes = [permissions.IsAuthenticated, CanPreviewCourtImport, IsSubscriptionActive]
    parser_classes = [JSONParser]
    throttle_classes = [CourtImportThrottle]
    serializer_class = SearchSerializer
    lookup_value_regex = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'no-store'
        return response

    def get_queryset(self):
        return CourtImportSession.objects.filter(
            owner=self.request.user, firm_id=self.request.user.firm_id,
            branch_id=self.request.court_import_branch_id,
        )

    def duplicate(self, cnr):
        if not cnr:
            return False
        user = self.request.user
        cases = Case.objects.filter(firm_id=user.firm_id) if user.firm_id else Case.objects.filter(
            firm__isnull=True, solo_advocate=user,
        )
        # Normalize legacy separators too. Never expose another case's ID or details.
        for value in cases.exclude(cnr_number__isnull=True).values_list('cnr_number', flat=True).iterator():
            try:
                if normalize_cnr(value) == cnr:
                    return True
            except ValueError:
                continue
        return False

    def envelope(self, session):
        cnr = ((session.preview or {}).get('identifiers') or {}).get('cnr_number') or session.criteria.get('cnr_number')
        target = authorized_case(self.request, session.target_case_id) if session.target_case_id else None
        return {
            'schema_version': 1, 'id': str(session.pk), 'state': session.state,
            'expires_at': session.expires_at.isoformat(),
            'criteria': {k: v for k, v in session.criteria.items() if not k.startswith('_')},
            'duplicate_cnr': False if target else self.duplicate(cnr) if cnr else None,
            'duplicate_check_complete': bool(cnr), 'preview': session.preview,
            'persistence_enabled': True,
            'preview_version': str(session.preview_version) if session.preview_version else None,
            'captured_at': session.captured_at,
            'confirmation_blockers': [] if target else preview_blockers(session),
            'refresh': refresh_preview(target, session) if target and session.preview else None,
        }

    def expired_response(self, session):
        if session.state == 'confirmed':
            return Response({'code': 'import_already_confirmed'}, status=409)
        if session.expires_at <= timezone.now() or session.state == 'expired':
            session.state, session.criteria, session.preview = 'expired', {}, None
            session.save(update_fields=['state', 'criteria', 'preview'])
            return Response({'code': 'import_expired'}, status=410)
        if session.state == 'cancelled':
            return Response({'code': 'import_cancelled'}, status=410)
        return None

    @action(detail=False, methods=['post'])
    def search(self, request):
        serializer = SearchSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        criteria = serializer.validated_data
        target_id = criteria.pop('refresh_case_id', None)
        target = authorized_case(request, target_id) if target_id else None
        if target:
            try:
                matches = criteria['method'] == 'cnr' and criteria.get('cnr_number') == normalize_cnr(target.cnr_number)
            except ValueError:
                matches = False
            if not matches:
                return Response({'code': 'identifier_mismatch'}, status=400)
        try:
            provider = ManualCourtProvider() if criteria['source_mode'] == 'pasted_plain_text' else get_provider()
            raw_result = provider.search(criteria.copy())
            result = ProviderResultSerializer(data=raw_result)
            if not result.is_valid():
                raise ProviderUnavailable()
            # Serialize again to apply output allowlists to nested provider values.
            search_result = ProviderResultSerializer(result.validated_data).data
        except ECourtsIndiaError as exc:
            return Response({'code': exc.code, 'detail': exc.detail, 'fallback': 'pasted_plain_text'}, status=exc.status)
        except Exception:
            return Response({'code': 'provider_unavailable',
                             'detail': 'Provider access is unavailable. Pasted court records remain supported.',
                             'fallback': 'pasted_plain_text'}, status=503)
        session = CourtImportSession.objects.create(
            target_case=target,
            owner=request.user, firm_id=request.user.firm_id,
            branch_id=request.court_import_branch_id, criteria={
                **criteria,
                '_provider': type(provider).__module__ + '.' + type(provider).__qualname__,
                '_candidate_ids': [candidate['id'] for candidate in search_result['candidates']],
                **({'_provider_capture': provider.prepared_capture} if getattr(provider, 'prepared_capture', None) else {}),
                **({'_refresh_base': revision(target)} if target else {}),
            },
            expires_at=timezone.now() + timedelta(minutes=30),
        )
        payload = self.envelope(session)
        payload['search'] = search_result
        return Response(payload, status=201)

    @action(detail=True, methods=['post'])
    def capture(self, request, pk=None):
        serializer = CaptureSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            session = get_object_or_404(self.get_queryset().select_for_update(), pk=pk)
            if session.target_case_id:
                authorized_case(request, session.target_case_id)
            expired = self.expired_response(session)
            if expired is not None:
                return expired
            criteria = session.criteria
            source_mode = 'pasted_plain_text'
            provider_preview = None
            if 'candidate_id' in serializer.validated_data:
                candidate_id = serializer.validated_data['candidate_id']
                if candidate_id not in criteria.get('_candidate_ids', []):
                    return Response({'code': 'unknown_candidate'}, status=400)
                try:
                    provider = get_provider()
                    provider_name = type(provider).__module__ + '.' + type(provider).__qualname__
                    if provider_name != criteria.get('_provider'):
                        raise ProviderUnavailable()
                    public_criteria = {k: v for k, v in criteria.items() if not k.startswith('_')}
                    if criteria.get('_provider_capture'):
                        public_criteria['_provider_capture'] = criteria['_provider_capture']
                    captured = ProviderCaptureSerializer(data=provider.capture(public_criteria, candidate_id))
                    if not captured.is_valid():
                        raise ProviderUnavailable()
                    text = captured.validated_data.get('text')
                    provider_preview = captured.validated_data.get('preview')
                    source_mode = 'configured_provider'
                except ECourtsIndiaError as exc:
                    return Response({'code': exc.code, 'detail': exc.detail, 'fallback': 'pasted_plain_text'}, status=exc.status)
                except Exception:
                    return Response({'code': 'provider_unavailable', 'fallback': 'pasted_plain_text'}, status=503)
            else:
                text = serializer.validated_data['text']
            expected = ({'expected_cnr': criteria['cnr_number']} if criteria['method'] == 'cnr' else {
                'expected_case_type': criteria['case_type'], 'expected_case_number': criteria['case_number'],
                'expected_year': criteria['year'],
            })
            preview = provider_preview if provider_preview is not None else preview_case_text(text, **expected)
            if provider_preview is not None and (
                criteria['method'] != 'cnr'
                or preview.get('identifiers', {}).get('cnr_number') != criteria.get('cnr_number')
            ):
                return Response({'code': 'identifier_mismatch'}, status=422)
            if source_mode == 'configured_provider':
                preview['source_mode'] = source_mode
                preview['warnings'] = [warning for warning in preview['warnings']
                                       if not warning.startswith('User-pasted text is unverified;')]
                preview['warnings'].append('Configured provider data is unverified; no case records were written.')
            if criteria['method'] == 'case_number':
                # Case numbers are not globally unique: court AND bench must match.
                for field, wanted in [('court_name', criteria['high_court']), ('bench', criteria['bench'])]:
                    actual = preview['court'][field]
                    if not actual or ' '.join(actual.split()).casefold() != ' '.join(wanted.split()).casefold():
                        preview['conflicts'].append({'code': 'court_identity_missing_or_mismatch', 'field': field})
                        preview['accepted'] = False
            if not preview['accepted']:
                return Response({'code': 'capture_rejected', 'preview': preview}, status=422)
            preview['source_attestation'] = 'user_confirmed_permitted_use'
            session.preview, session.state = preview, 'preview_ready'
            session.preview_version, session.captured_at = uuid.uuid4(), timezone.now()
            session.save(update_fields=['preview', 'state', 'preview_version', 'captured_at'])
            return Response(self.envelope(session))

    @action(detail=True, methods=['get'])
    def preview(self, request, pk=None):
        with transaction.atomic():
            session = get_object_or_404(self.get_queryset().select_for_update(), pk=pk)
            expired = self.expired_response(session)
            if expired is not None:
                return expired
            return Response(self.envelope(session))

    @action(detail=True, methods=['post'])
    def cancel(self, request, pk=None):
        serializer = EmptySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            session = get_object_or_404(self.get_queryset().select_for_update(), pk=pk)
            if session.state == 'confirmed':
                return Response({'code': 'import_already_confirmed'}, status=409)
            session.criteria, session.preview, session.state = {}, None, 'cancelled'
            session.save(update_fields=['criteria', 'preview', 'state'])
        return Response({'id': str(session.pk), 'state': 'cancelled'})

    @action(detail=False, methods=['get'])
    def selections(self, request):
        branch = request.query_params.get('branch_id')
        if branch:
            try:
                branch = uuid.UUID(branch)
            except ValueError:
                return Response({'code': 'invalid_branch'}, status=400)
        pools = selection_querysets(request.user, branch)
        def people(query):
            return [{'id': str(item.pk), 'label': item.get_full_name() or item.username} for item in query]
        return Response({
            'clients': [{'id': str(item.pk), 'label': item.get_full_name()} for item in pools['clients']],
            'advocates': people(pools['advocates']), 'paralegals': people(pools['paralegals']),
            'branches': [{'id': str(item.pk), 'label': item.branch_name} for item in pools['branches']],
            'branch_locked': request.user.user_type != 'super_admin',
            'branch_id': str(pools['branch_id']) if pools['branch_id'] else None,
            'advocate_locked': request.user.user_type == 'advocate',
            'default_advocate_id': str(request.user.pk) if request.user.user_type == 'advocate' else None,
        })

    @action(detail=True, methods=['post'])
    def confirm(self, request, pk=None):
        return self._confirm(request, pk)

    @action(detail=True, methods=['post'], url_path='apply-refresh')
    def apply_refresh(self, request, pk=None):
        return self._confirm(request, pk, refresh=True)

    def _confirm(self, request, pk, refresh=False):
        serializer = (RefreshSerializer if refresh else ConfirmSerializer)(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            with transaction.atomic():
                if connection.vendor == 'postgresql':
                    with connection.cursor() as cursor:
                        cursor.execute("SET LOCAL lock_timeout = '5s'")
                # Serialize within scope before taking actor locks; this avoids
                # two different actors holding each other's assignment rows.
                from firms.models import Firm
                from accounts.models import CustomUser, UserFirmRole
                firm_id = request.user.firm_id
                firm = Firm.objects.select_for_update(no_key=connection.vendor == 'postgresql').get(pk=firm_id) if firm_id else None
                fresh = CustomUser.objects.select_for_update(no_key=connection.vendor == 'postgresql').get(pk=request.user.pk)
                if fresh.firm_id != firm_id:
                    raise PermissionDenied('Active firm changed. Reload the import.')
                if firm:
                    fresh.firm = firm
                    list(UserFirmRole.objects.select_for_update().filter(user=fresh, firm=firm))
                request.user = fresh
                if not CanPreviewCourtImport().has_permission(request, self):
                    raise PermissionDenied('Your import permissions have changed.')
                IsSubscriptionActive().has_permission(request, self)
                session = get_object_or_404(self.get_queryset().select_for_update(), pk=pk)
                if bool(session.target_case_id) != refresh:
                    raise ImportConflict('wrong_confirmation_action')
                if refresh:
                    case, replayed, calendar_note = apply_refresh(request, session, data)
                    return Response({'state': 'confirmed', 'case_id': str(case.pk), 'replayed': replayed,
                                     'calendar_note': calendar_note})
                if session.state == 'confirmed':
                    if session.confirmation_fingerprint != fingerprint(data):
                        raise ImportConflict('confirmation_request_changed')
                    case = session.confirmed_case
                    if not case:
                        raise ImportConflict('confirmed_case_unavailable')
                    if (case.firm_id != fresh.firm_id or
                        (fresh.user_type == 'advocate' and case.assigned_advocate_id != fresh.pk) or
                        (fresh.user_type == 'admin' and case.branch_id != request.court_import_branch_id)):
                        raise PermissionDenied('The imported case is no longer in your authorized scope.')
                    replayed = True
                else:
                    expired = self.expired_response(session)
                    if expired is not None:
                        return expired
                    case = create_imported_case(fresh, session, data, request)
                    replayed = False
                portal = {'super_admin': 'super-admin', 'admin': 'firm-admin', 'advocate': 'advocate'}[fresh.user_type]
                return Response({'state': 'confirmed', 'case_id': str(case.pk), 'replayed': replayed,
                                 'detail_path': f'/{portal}/cases/{case.pk}'}, status=200 if replayed else 201)
        except OperationalError:
            return Response({'code': 'confirmation_retryable', 'detail': 'Confirmation is busy. Retry the same request.'}, status=503)
