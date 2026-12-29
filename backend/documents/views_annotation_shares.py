from hashlib import sha256
from pathlib import PurePosixPath
from uuid import UUID

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.files.storage import default_storage
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.db.models import Exists, OuterRef, Q
from django.http import FileResponse, HttpResponseRedirect
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import serializers

from accounts.models import UserFirmRole
from audit.models import AuditLog
from cases.models import Case
from cases.access import case_access, default_case_access, owned_cases, visible_cases
from clients.models import Client

from .excerpt_assets import excerpt_transport_urls, excerpt_name, excerpt_url, refresh_excerpt_urls, snapshot_excerpt_names
from .models import FilledCourtForm, UserDocument
from .models_annotation_shares import PdfAnnotationRecipient, PdfAnnotationShare
from .serializers_annotation_shares import (
    CreateShareSerializer,
    DocumentSelectionSerializer,
    ReviewCommentSerializer,
    UpdateAnnotationsSerializer,
    UpdateRecipientsSerializer,
    UpdateWorkspaceSerializer,
)
from .serializers_versions import _sanitize_null_bytes
from .views_versions import _offload_base64_images_to_cdn
from .shared_versions import baseline, record, history_access, version_data


class VersionRestoreSerializer(serializers.Serializer):
    revision = serializers.IntegerField(min_value=1)
    operation_id = serializers.UUIDField()


class VersionNameSerializer(serializers.Serializer):
    version_name = serializers.CharField(max_length=255, allow_blank=False)


def _case_people(case):
    return {case.assigned_advocate_id, case.solo_advocate_id, case.assigned_paralegal_id, case.client.user_account_id if case.client_id else None} - {None}


def _eligible_people(case, owner):
    people = _case_people(case)
    accounts = get_user_model().objects.filter(is_active=True).exclude(pk=owner.pk)
    if case.firm_id is None:
        return accounts.filter(pk__in=people)
    memberships = UserFirmRole.objects.filter(user=OuterRef("pk"), firm_id=case.firm_id)
    staff_memberships = memberships.filter(is_active=True).exclude(user_type="client")
    return accounts.annotate(
        active_staff_membership=Exists(staff_memberships),
        recorded_membership=Exists(memberships),
    ).filter(
        Q(pk__in=people)
        | Q(active_staff_membership=True)
        | (Q(firm_id=case.firm_id, recorded_membership=False) & ~Q(user_type="client"))
    )


def _person(user, case_people, role=None, in_firm=False):
    return {
        "id": str(user.pk),
        "name": user.get_full_name() or user.username,
        "email": user.email,
        "role": role or user.user_type,
        "is_case_person": user.pk in case_people,
        "is_firm_member": in_firm,
    }


def _pdf_source(case, identifier):
    if identifier == f"doc-master-{case.pk}":
        document = UserDocument.objects.filter(case=case, is_deleted=False).filter(
            Q(document_title__icontains="master case filing pack") |
            Q(document_title__icontains="master_case_filing_pack")
        ).order_by("-updated_at").first()
        if not document:
            raise NotFound("This filing pack is unavailable.")
        return document.document_file, document.document_title

    prefix, _, source_id = identifier[4:].partition("-")
    if not identifier.startswith("doc-") or prefix not in ("case", "form"):
        raise NotFound("Open a case PDF to share annotations.")
    try:
        source_id = UUID(source_id)
    except ValueError:
        raise NotFound("This case PDF is unavailable.")
    if prefix == "case":
        document = UserDocument.objects.filter(pk=source_id, case=case, is_deleted=False).first()
        if document:
            return document.document_file, document.document_title or PurePosixPath(document.document_file.name).name
    # Filing-pack rows for court forms have also been synced as doc-case IDs.
    form = get_object_or_404(
        FilledCourtForm.objects.select_related("template").exclude(status="draft"), pk=source_id, case=case,
    )
    return form.generated_pdf, form.template.name


def _available_pdf(case, identifier):
    file, title = _pdf_source(case, identifier)
    if not file or not file.name.lower().endswith(".pdf"):
        raise NotFound("Open a saved case PDF to share annotations.")
    return file, title


def _log_access_change(share, actor, person, action_code, description):
    AuditLog.objects.create(
        user=actor,
        firm_id=share.case.firm_id,
        action=action_code,
        resource_type="documents",
        resource_id=str(share.pk),
        description=f"{description} · {share.document_title} · {person.get_full_name() or person.username}",
    )


class PdfAnnotationShareViewSet(viewsets.GenericViewSet):
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        access = PdfAnnotationRecipient.objects.filter(share_id=OuterRef("pk"), user=user)
        return PdfAnnotationShare.objects.select_related("case__client", "shared_by").annotate(
            is_recipient=Exists(access)
        ).filter(case_id__in=visible_cases(user))

    def _owned_case(self, case_id):
        return get_object_or_404(owned_cases(self.request.user).select_related("client"), pk=case_id)

    def _get_share(self, pk, *, lock=False):
        queryset = self.get_queryset()
        if lock:
            queryset = queryset.select_for_update(of=("self",))
        return get_object_or_404(queryset, pk=pk)

    def _access(self, share):
        access = case_access(self.request.user, share.case)
        if access is None:
            raise NotFound()
        return access

    def _summary(self, share):
        access = self._access(share)
        grant = share.recipients.filter(user=self.request.user).first() if access != 'manage' else None
        summary = {
            "id": str(share.pk),
            "document_identifier": share.document_identifier,
            "document_title": share.document_title,
            "shared_by": share.shared_by.get_full_name() or share.shared_by.username,
            "access": access,
            "case_id": str(share.case_id),
            "created_at": share.created_at,
            "updated_at": share.updated_at,
        }
        if grant:
            summary["unread"] = grant.seen_at is None
            summary["shared_at"] = grant.notified_at
        if access == "manage":
            summary["owner_role"] = self.request.user.user_type
            summary["case_id"] = str(share.case_id)
            summary["case_title"] = share.case.case_title
            summary["recipients"] = [
                {
                    "id": str(item.user_id),
                    "name": item.user.get_full_name() or item.user.username,
                    "email": item.user.email,
                    "role": item.user.user_type,
                    "access": item.access,
                    "shared_at": item.notified_at,
                }
                for item in share.recipients.all()
            ]
        return summary

    def _detail(self, share):
        latest = share.versions.first()
        result = {
            **self._summary(share),
            "annotations": share.annotations,
            "workspace_snapshot": share.workspace_snapshot or {},
            "excerpt_urls": excerpt_transport_urls(share.workspace_snapshot, share.case_id, self.request),
            "revision": share.revision,
            "pdf_revision": sha256(share.file_name.encode()).hexdigest(),
            'last_saved_at': latest.created_at if latest else share.updated_at,
            'last_saved_by': latest.author_name if latest else None,
        }
        if result["access"] == "manage":
            result["owner_email"] = self.request.user.email
            result["owner_name"] = self.request.user.get_full_name() or self.request.user.username
            case_people = _case_people(share.case)
            result["recipients"] = [
                {**_person(grant.user, case_people), "access": grant.access}
                for grant in share.recipients.select_related("user").order_by("user__first_name", "user__last_name")
            ]
        return result

    def _candidates(self, case):
        roles = dict(UserFirmRole.objects.filter(firm_id=case.firm_id, is_active=True).values_list("user_id", "user_type"))
        people = _case_people(case)
        candidates = [
            _person(
                user, people, roles.get(user.pk),
                in_firm=case.firm_id is not None and (user.pk in roles or user.firm_id == case.firm_id),
            )
            for user in _eligible_people(case, self.request.user).order_by("first_name", "last_name", "email")
        ]
        client = case.client
        if client and client.firm_id == case.firm_id:
            if client.user_account_id is None:
                candidates.insert(0, {
                    "id": str(client.pk),
                    "name": client.get_full_name().strip(),
                    "email": client.email,
                    "role": "client",
                    "is_case_person": True,
                    "is_firm_member": False,
                    "needs_account": True,
                })
            else:
                for candidate in candidates:
                    if candidate["id"] == str(client.user_account_id):
                        candidate["name"] = client.get_full_name().strip() or candidate["name"]
                        if client.email and client.email.casefold() != candidate["email"].casefold():
                            candidate["contact_email"] = client.email
                        break
        grants = PdfAnnotationRecipient.objects.filter(share__case=case, share__case_access_authorized=True).values_list('user_id', 'access')
        priority = {'view': 1, 'comment': 2, 'edit': 3}
        access_by_user = {}
        for user_id, access in grants:
            key = str(user_id)
            if priority[access] > priority.get(access_by_user.get(key), 0):
                access_by_user[key] = access
        for candidate in candidates:
            candidate['granted_access'] = access_by_user.get(candidate['id'])
            if not candidate.get('needs_account'):
                candidate_user = get_user_model().objects.get(pk=candidate['id'])
                candidate['default_access'] = default_case_access(candidate_user, case)
                candidate['effective_access'] = case_access(candidate_user, case)
                candidate['access_source'] = 'assignment' if candidate['default_access'] == 'edit' else 'hierarchy' if candidate['default_access'] == 'view' else None
        return candidates

    def _save_recipients(self, share, recipients):
        requested = {item["user_id"]: item["access"] for item in recipients}
        if len(requested) != len(recipients):
            raise ValidationError({"recipients": "Each person can have only one access level."})
        eligible = _eligible_people(share.case, self.request.user).in_bulk(requested)
        if eligible.keys() != requested.keys():
            raise ValidationError({"recipients": "One or more recipients no longer belong to the law firm or case."})
        # Every draft for the case carries the same explicit grants. Serialize changes
        # against the case so a concurrent share creation cannot resurrect removed access.
        for target in PdfAnnotationShare.objects.select_for_update().filter(case=share.case).order_by('pk'):
            changed = self._apply_recipients(target, requested, eligible)
            if not target.case_access_authorized:
                target.case_access_authorized = True
                target.save(update_fields=['case_access_authorized'])
                changed = True
            if target.pk != share.pk and changed:
                self._save_revision(target, ())

    def _apply_recipients(self, share, requested, eligible):
        changed = False
        grants = {grant.user_id: grant for grant in share.recipients.select_related("user")}
        for user_id, grant in grants.items():
            if user_id not in requested:
                changed = True
                grant.delete()
                _log_access_change(share, self.request.user, grant.user, "annotation_access_revoked", "Removed annotation access")
        for user_id, access in requested.items():
            grant = grants.get(user_id)
            if grant and grant.access == access:
                continue
            changed = True
            PdfAnnotationRecipient.objects.update_or_create(
                share=share, user_id=user_id,
                defaults={"access": access, "notified_at": timezone.now(), "seen_at": None},
            )
            label = PdfAnnotationRecipient.Access(access).label
            action_code = "annotation_access_changed" if grant else "annotation_shared"
            _log_access_change(share, self.request.user, eligible[user_id], action_code, f"Annotation access set to {label}")
        return changed

    def list(self, request):
        shares = self.get_queryset()
        if "case_id" in request.query_params or "document_identifier" in request.query_params:
            selection = DocumentSelectionSerializer(data=request.query_params)
            selection.is_valid(raise_exception=True)
            case = get_object_or_404(visible_cases(request.user), pk=selection.validated_data["case_id"])
            identifier = selection.validated_data["document_identifier"]
            shares = shares.filter(
                case=case, document_identifier=identifier,
            )
            if request.query_params.get("current") == "1":
                file, _ = _available_pdf(case, identifier)
                shares = shares.filter(file_name=file.name)
        elif request.query_params.get("direction") == "received":
            shares = shares.filter(is_recipient=True, case_access_authorized=True)
        elif request.query_params.get("direction") == "sent":
            shares = shares.filter(case_id__in=owned_cases(request.user))
        shares = shares.prefetch_related("recipients__user")
        page = self.paginate_queryset(shares)
        response = self.get_paginated_response([self._summary(share) for share in page])
        response["Cache-Control"] = "private, no-store"
        return response

    @action(detail=False, methods=['post'], url_path='ensure-case-draft')
    @transaction.atomic
    def ensure_case_draft(self, request):
        """Open one server-backed workspace without granting sharing access."""
        from firms.permissions import IsSubscriptionActive
        from .models_versions import CaseDraftVersion
        if not IsSubscriptionActive().has_permission(request, self):
            raise PermissionDenied('An active subscription is required.')
        selection = DocumentSelectionSerializer(data={
            'case_id': request.data.get('case_id'),
            'document_identifier': request.data.get('document_identifier') or f"doc-master-{request.data.get('case_id')}",
        })
        selection.is_valid(raise_exception=True)
        case = get_object_or_404(visible_cases(request.user), pk=selection.validated_data['case_id'])
        Case.objects.select_for_update().get(pk=case.pk)
        identifier = selection.validated_data['document_identifier']
        try:
            file, title = _available_pdf(case, identifier)
        except NotFound:
            # Reuse the existing compiler only for an editor, never give a viewer
            # permission to modify the filing pack while opening the draft.
            if identifier != f'doc-master-{case.pk}' or case_access(request.user, case) not in ('manage', 'edit'):
                raise
            sources = UserDocument.objects.filter(case=case, is_deleted=False).exclude(document_title__icontains='master case filing pack')
            if not sources.exists() and not FilledCourtForm.objects.filter(case=case).exclude(status='draft').exists():
                return Response({'detail': 'Add case documents before opening the drafting workspace.'}, status=409)
            from .services.pdf_merger import generate_merged_case_filing_pdf
            generate_merged_case_filing_pdf(str(case.pk), request.user)
            file, title = _available_pdf(case, identifier)
        shares = PdfAnnotationShare.objects.select_for_update().filter(case=case, document_identifier=identifier)
        share = shares.filter(file_name=file.name).order_by('-updated_at', '-pk').first()
        if not share:
            # Do not silently fork an existing history if its PDF needs alignment.
            existing = shares.order_by('-updated_at', '-pk').first()
            if existing:
                return Response({'detail': 'The filing PDF changed. Refresh the case documents before opening this draft.'}, status=409)
            owner = case.created_by or case.solo_advocate or case.assigned_advocate
            if not owner:
                return Response({'detail': 'This case needs an identified owner before its workspace can be opened.'}, status=409)
            previous = CaseDraftVersion.objects.filter(case=case, document_identifier=identifier).order_by('-version_number', '-created_at').first()
            snapshot = _sanitize_null_bytes(previous.snapshot_data if previous else {})
            # Undo stacks are private browser state, not published version history.
            snapshot.pop('historyPast', None)
            snapshot.pop('historyFuture', None)
            snapshot = _offload_base64_images_to_cdn(snapshot, str(case.pk), request)
            if identifier == f'doc-master-{case.pk}':
                from .services.pdf_merger import _align_share_with_manifest, _load_master_pack_manifest
                _, manifest = _load_master_pack_manifest(case.pk)
                if manifest:
                    snapshot, _, _, _ = _align_share_with_manifest(snapshot, [], new_manifest=manifest)
            share = PdfAnnotationShare.objects.create(case=case, document_identifier=identifier,
                document_title=title, file_name=file.name, shared_by=owner,
                workspace_snapshot=snapshot, annotations=[], case_access_authorized=False)
            initial = record(share, previous.created_by if previous and previous.created_by else owner, kind='initial')
            if previous:
                initial.version_name = 'Previous saved case workspace'
                initial.created_at = previous.created_at
                if not previous.created_by_id:
                    initial.created_by = None
                    initial.author_name = 'Unknown editor (previous saved workspace)'
                    initial.author_role = ''
                initial.save(update_fields=['version_name', 'created_at', 'created_by', 'author_name', 'author_role'])
        response = Response(self._summary(share))
        response['Cache-Control'] = 'private, no-store'
        return response

    @action(detail=False)
    def notifications(self, request):
        grants = PdfAnnotationRecipient.objects.filter(
            user=request.user, share_id__in=self.get_queryset().filter(is_recipient=True, case_access_authorized=True).values("id"),
        ).select_related("share__shared_by").order_by("-notified_at", "-id")
        response = Response({
            "unread_count": grants.filter(seen_at__isnull=True).count(),
            "results": [
                {
                    "id": str(grant.share_id),
                    "document_title": grant.share.document_title,
                    "shared_by": grant.share.shared_by.get_full_name() or grant.share.shared_by.username,
                    "access": grant.access,
                    "notified_at": grant.notified_at,
                    "unread": grant.seen_at is None,
                }
                for grant in grants[:10]
            ],
        })
        response["Cache-Control"] = "private, no-store"
        return response

    @action(detail=True, methods=["post"], url_path="seen")
    def seen(self, request, pk=None):
        share = self._get_share(pk)
        share.recipients.filter(user=request.user, seen_at__isnull=True).update(seen_at=timezone.now())
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False)
    def candidates(self, request):
        serializer = DocumentSelectionSerializer(data=request.query_params)
        serializer.is_valid(raise_exception=True)
        case = self._owned_case(serializer.validated_data["case_id"])
        _available_pdf(case, serializer.validated_data["document_identifier"])
        return Response(self._candidates(case))

    @action(detail=False, methods=["post"], url_path="setup-case-client")
    @transaction.atomic
    def setup_case_client(self, request):
        serializer = DocumentSelectionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        case = self._owned_case(serializer.validated_data["case_id"])
        _available_pdf(case, serializer.validated_data["document_identifier"])
        client = get_object_or_404(Client.objects.select_for_update(), pk=case.client_id, firm_id=case.firm_id)
        case.client = client
        users = get_user_model()
        if client.user_account_id:
            account = get_object_or_404(_eligible_people(case, request.user), pk=client.user_account_id, user_type="client")
        else:
            email = client.email.strip().lower()
            phone = client.phone_number.strip()
            try:
                validate_email(email)
                users._meta.get_field("phone_number").clean(phone, None)
            except DjangoValidationError:
                raise ValidationError({"detail": "Save a valid email and phone number on the case client’s profile first."})
            if users.objects.filter(
                Q(email__iexact=email) | Q(username__iexact=email) | Q(phone_number__endswith=phone.lstrip("+")[-10:])
            ).exists():
                raise ValidationError({"detail": "The client’s email or phone is already used by a portal account. Verify the account link on the client profile before sharing."})
            try:
                with transaction.atomic():
                    account = users.objects.create_user(
                        username=f"client_{client.pk.hex}", email=email, phone_number=phone,
                        first_name=client.first_name, last_name=client.last_name,
                        user_type="client", firm_id=case.firm_id, password_set=False,
                    )
                    client.user_account = account
                    client.save(update_fields=["user_account", "updated_at"])
            except IntegrityError:
                raise ValidationError({"detail": "The client account could not be set up. Check the email and phone on the client profile."})
        person = _person(account, _case_people(case), role="client")
        person["name"] = client.get_full_name().strip() or person["name"]
        return Response(person)

    @action(detail=True, url_path="eligible-recipients")
    def eligible_recipients(self, request, pk=None):
        share = self._get_share(pk)
        if self._access(share) != "manage":
            raise PermissionDenied("Only the draft owner can manage access.")
        return Response(self._candidates(share.case))

    @transaction.atomic
    def create(self, request):
        serializer = CreateShareSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        case = self._owned_case(data["case_id"])
        file, title = _available_pdf(case, data["document_identifier"])
        digest = sha256()
        try:
            with file.storage.open(file.name, "rb") as source:
                for chunk in source.chunks():
                    digest.update(chunk)
        except FileNotFoundError:
            raise NotFound("The case PDF is no longer available.")
        if digest.hexdigest() != data["source_digest"]:
            return Response(
                {"detail": "This PDF differs from the saved case PDF. Open the saved PDF in DocuMind to share its annotations."},
                status=status.HTTP_409_CONFLICT,
            )
        Case.objects.select_for_update().get(pk=case.pk)
        if PdfAnnotationShare.objects.filter(
            case=case, document_identifier=data["document_identifier"], file_name=file.name,
        ).exists():
            return Response(
                {"detail": "This PDF already has a shared draft. Reload access to update its recipients."},
                status=status.HTTP_409_CONFLICT,
            )
        workspace_snapshot = _sanitize_null_bytes(data.get("workspace_snapshot") or {})
        workspace_snapshot = _offload_base64_images_to_cdn(workspace_snapshot, str(case.pk), request)
        annotations = data["annotations"]
        if data["document_identifier"] == f"doc-master-{case.pk}":
            from .services.pdf_merger import _align_share_with_manifest, _load_master_pack_manifest
            _, master_manifest = _load_master_pack_manifest(case.pk)
            if master_manifest:
                workspace_snapshot, annotations, _, _ = _align_share_with_manifest(
                    workspace_snapshot, annotations, new_manifest=master_manifest
                )
        share = PdfAnnotationShare.objects.create(
            case=case, document_identifier=data["document_identifier"], document_title=title,
            file_name=file.name, shared_by=request.user, case_access_authorized=True, annotations=annotations,
            workspace_snapshot=workspace_snapshot,
        )
        self._save_recipients(share, data["recipients"])
        record(share, request.user, kind='initial')
        return Response(self._detail(share), status=status.HTTP_201_CREATED)

    def retrieve(self, request, pk=None):
        response = Response(self._detail(self._get_share(pk)))
        response["Cache-Control"] = "private, no-store"
        return response

    @action(detail=True)
    def sync(self, request, pk=None):
        share = get_object_or_404(
            self.get_queryset().defer("annotations", "workspace_snapshot"),
            pk=pk,
        )
        current_access = self._access(share)
        can_comment = current_access != PdfAnnotationRecipient.Access.VIEW
        comments_qs = share.comments
        comment_count = comments_qs.count()
        latest_comment_id = (
            comments_qs.order_by("-created_at", "-id").values_list("id", flat=True).first()
        )
        last_comment_id = str(latest_comment_id) if latest_comment_id else ""

        known_revision = request.query_params.get("revision")
        known_access = request.query_params.get("access")
        known_comment_count = request.query_params.get("comment_count")
        known_last_comment_id = request.query_params.get("last_comment_id")

        unchanged = (
            known_revision is not None
            and known_revision.isdigit()
            and int(known_revision) == share.revision
            and known_access == current_access
            and known_comment_count is not None
            and known_comment_count.isdigit()
            and int(known_comment_count) == comment_count
            and (known_last_comment_id or "") == last_comment_id
        )
        if unchanged:
            payload = {"changed": False, "revision": share.revision, "access": current_access}
        else:
            full_share = self._get_share(pk)
            comments = ReviewCommentSerializer(
                full_share.comments.select_related("author"),
                many=True,
                context={"request": request, "can_comment": can_comment},
            ).data
            payload = {"changed": True, "detail": self._detail(full_share), "comments": comments}
        response = Response(payload)
        response["Cache-Control"] = "private, no-store"
        return response

    @action(detail=True)
    def pdf(self, request, pk=None):
        share = self._get_share(pk)
        _pdf_source(share.case, share.document_identifier)
        if getattr(settings, "ALWAYS_UPLOAD_FILES_TO_AWS", False):
            response = HttpResponseRedirect(default_storage.url(share.file_name))
            response["Cache-Control"] = "private, no-store"
            return response
        try:
            file = default_storage.open(share.file_name, "rb")
        except FileNotFoundError:
            raise NotFound("The shared PDF is no longer available.")
        response = FileResponse(file, content_type="application/pdf", filename="shared-document.pdf")
        response["Cache-Control"] = "private, no-store"
        return response

    @action(detail=True, methods=['post'], url_path='excerpt-url')
    def excerpt_asset(self, request, pk=None):
        share = self._get_share(pk)
        name = excerpt_name(request.data.get('image_url'), share.case_id)
        if not name:
            raise ValidationError({'image_url': 'Choose a picture excerpt from this draft.'})
        allowed = name in snapshot_excerpt_names(share.workspace_snapshot, share.case_id)
        if not allowed and self._access(share) in ('manage', 'edit'):
            allowed = any(name in snapshot_excerpt_names(snapshot, share.case_id)
                          for snapshot in share.versions.values_list('snapshot_data', flat=True).iterator())
        if not allowed:
            raise NotFound('This picture excerpt is unavailable in this draft.')
        response = Response({'url': excerpt_url(name, request)})
        response['Cache-Control'] = 'private, no-store'
        return response

    def _save_revision(self, share, fields):
        baseline(share)
        share.revision += 1
        share.save(update_fields=[*fields, "revision", "updated_at"])
        record(share, self.request.user, kind='edit' if fields else 'access')
        return Response(self._detail(share))

    @staticmethod
    def _conflict():
        return Response(
            {"detail": "This share changed. Refresh it and try again."},
            status=status.HTTP_409_CONFLICT,
        )

    @action(detail=True, methods=["put"])
    @transaction.atomic
    def annotations(self, request, pk=None):
        share = self._get_share(pk, lock=True)
        if self._access(share) not in ("manage", PdfAnnotationRecipient.Access.EDIT):
            raise PermissionDenied("You need edit access to change draft annotations.")
        _pdf_source(share.case, share.document_identifier)
        serializer = UpdateAnnotationsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if data["revision"] != share.revision:
            return self._conflict()
        baseline(share)
        annotations = data["annotations"]
        if share.document_identifier == f"doc-master-{share.case_id}":
            from .services.pdf_merger import _align_share_with_manifest, _load_master_pack_manifest
            _, master_manifest = _load_master_pack_manifest(share.case_id)
            if master_manifest:
                _, annotations, _, _ = _align_share_with_manifest(
                    share.workspace_snapshot, annotations, new_manifest=master_manifest
                )
        share.annotations = annotations
        return self._save_revision(share, ("annotations",))

    @action(detail=True, methods=["put"])
    @transaction.atomic
    def workspace(self, request, pk=None):
        share = self._get_share(pk, lock=True)
        if self._access(share) not in ("manage", PdfAnnotationRecipient.Access.EDIT):
            raise PermissionDenied("You need edit access to change this LiquidText draft.")
        _pdf_source(share.case, share.document_identifier)
        serializer = UpdateWorkspaceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if data["revision"] != share.revision:
            return self._conflict()
        snapshot = _sanitize_null_bytes(data["workspace_snapshot"])
        snapshot = _offload_base64_images_to_cdn(snapshot, str(share.case_id), request)
        annotations = data.get("annotations", share.annotations)
        if share.document_identifier == f"doc-master-{share.case_id}":
            from .services.pdf_merger import _align_share_with_manifest, _load_master_pack_manifest
            _, master_manifest = _load_master_pack_manifest(share.case_id)
            if master_manifest:
                snapshot, annotations, _, _ = _align_share_with_manifest(
                    snapshot, annotations, new_manifest=master_manifest
                )
        baseline(share)
        share.workspace_snapshot = snapshot
        updated_fields = ["workspace_snapshot"]
        if "annotations" in data or annotations != share.annotations:
            share.annotations = annotations
            updated_fields.append("annotations")
        return self._save_revision(share, tuple(updated_fields))

    @action(detail=True, methods=["get", "post"])
    @transaction.atomic
    def comments(self, request, pk=None):
        share = self._get_share(pk, lock=request.method == "POST")
        can_comment = self._access(share) != PdfAnnotationRecipient.Access.VIEW
        context = {"request": request, "can_comment": can_comment, "share": share}
        if request.method == "GET":
            serializer = ReviewCommentSerializer(share.comments.select_related("author"), many=True, context=context)
            response = Response(serializer.data)
            response["Cache-Control"] = "private, no-store"
            return response
        if not can_comment:
            raise PermissionDenied("You need comment or edit access to post a review comment.")
        _pdf_source(share.case, share.document_identifier)
        serializer = ReviewCommentSerializer(data=request.data, context=context)
        serializer.is_valid(raise_exception=True)
        serializer.save(share=share, author=request.user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["delete"], url_path=r"comments/(?P<comment_id>[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})")
    @transaction.atomic
    def remove_comment(self, request, pk=None, comment_id=None):
        share = self._get_share(pk, lock=True)
        if self._access(share) == PdfAnnotationRecipient.Access.VIEW:
            raise PermissionDenied("You need comment or edit access to remove your comment.")
        comment = get_object_or_404(share.comments, pk=comment_id, author=request.user)
        comment.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["put"])
    @transaction.atomic
    def recipients(self, request, pk=None):
        share = self._get_share(pk)
        if self._access(share) != "manage":
            raise PermissionDenied("Only the draft owner can change access.")
        Case.objects.select_for_update().get(pk=share.case_id)
        share = self._get_share(pk, lock=True)
        serializer = UpdateRecipientsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if data["revision"] != share.revision:
            return self._conflict()
        self._save_recipients(share, data["recipients"])
        return self._save_revision(share, ())

    @action(detail=True, methods=['get'])
    @transaction.atomic
    def versions(self, request, pk=None):
        share = self._get_share(pk, lock=True)
        history_access(self, share)
        baseline(share)
        query = share.versions.select_related('restored_from').all()
        if request.query_params.get('named') == '1':
            query = query.filter(is_named=True)
        total = query.count()
        cursor = request.query_params.get('before')
        if cursor:
            if not cursor.isdigit() or len(cursor) > 10 or not 0 < int(cursor) < 2147483648:
                raise ValidationError({'before': 'A positive revision is required.'})
            query = query.filter(revision__lt=int(cursor))
        rows = list(query[:21])
        return Response({'results': [version_data(item) for item in rows[:20]], 'count': total,
                         'next_before': rows[19].revision if len(rows) > 20 else None,
                         'current_revision': share.revision})

    @action(detail=True, methods=['get'], url_path=r'versions/(?P<version_id>[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})')
    def version_detail(self, request, pk=None, version_id=None):
        share = self._get_share(pk)
        history_access(self, share)
        result = {**version_data(get_object_or_404(share.versions, pk=version_id), detail=True), 'current_revision': share.revision}
        result['snapshot_data'] = refresh_excerpt_urls(result.get('snapshot_data'), share.case_id, request)
        return Response(result)

    @action(detail=True, methods=['post'], url_path=r'versions/(?P<version_id>[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})/name')
    @transaction.atomic
    def name_version(self, request, pk=None, version_id=None):
        share = self._get_share(pk, lock=True)
        history_access(self, share)
        serializer = VersionNameSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        version = get_object_or_404(share.versions, pk=version_id)
        version.version_name = serializer.validated_data['version_name']
        version.is_named = True
        version.save(update_fields=['version_name', 'is_named'])
        return Response(version_data(version))

    @action(detail=True, methods=['post'], url_path=r'versions/(?P<version_id>[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})/restore')
    @transaction.atomic
    def restore_version(self, request, pk=None, version_id=None):
        share = self._get_share(pk, lock=True)
        history_access(self, share)
        serializer = VersionRestoreSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        version = get_object_or_404(share.versions, pk=version_id)
        replay = share.versions.filter(operation_id=data['operation_id']).first()
        if replay:
            if replay.created_by_id != request.user.pk or replay.restored_from_id != version.pk:
                return self._conflict()
            return Response({'detail': self._detail(share), 'version': version_data(replay), 'replayed': True})
        if share.revision != data['revision'] or version.source_file_name != share.file_name:
            return self._conflict()
        _pdf_source(share.case, share.document_identifier)
        share.workspace_snapshot, share.annotations = version.snapshot_data, version.annotations
        share.revision += 1
        share.save(update_fields=['workspace_snapshot', 'annotations', 'revision', 'updated_at'])
        restored = record(share, request.user, kind='restore', restored_from=version, operation_id=data['operation_id'])
        return Response({'detail': self._detail(share), 'version': version_data(restored), 'replayed': False})

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        return response
