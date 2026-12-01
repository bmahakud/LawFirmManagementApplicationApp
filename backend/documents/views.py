import logging
from rest_framework import viewsets, permissions, status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import PermissionDenied
from django.utils import timezone
from django.db.models import Q
from .models import UserDocument
from .serializers import UserDocumentSerializer, UserDocumentListSerializer

logger = logging.getLogger(__name__)


class UserDocumentViewSet(viewsets.ModelViewSet):
    """
    ViewSet for managing documents with soft-delete and permission-based access.
    
    Permissions:
    - Super Admin: Can see all documents in their firm
    - Advocate: Can see documents for clients assigned to them
    - Client: Can see only their own documents
    - Everyone can upload documents
    """
    permission_classes = [permissions.IsAuthenticated]

    def get_permissions(self):
        if self.action in ['filing_pack_manifest', 'filing_pack_items']:
            return [permissions.AllowAny()]
        return super().get_permissions()
    
    def get_serializer_class(self):
        if self.action == 'list':
            return UserDocumentListSerializer
        return UserDocumentSerializer
    
    def get_queryset(self):
        """
        Filter documents based on user permissions.
        
        Document Visibility Rules:
        1. Advocates:
           - Documents uploaded by advocate
           - Documents in advocate's firm
           - Documents linked to cases assigned to advocate (assigned_advocate or solo_advocate)
           - Documents linked to clients assigned to advocate
        
            2. Clients:
           - Documents uploaded by client
           - Documents linked to client's profile or client's cases
        
        3. Admins / Super Admins:
           - All documents in their firm
        
        4. Platform Owners:
           - All documents
        """
        user = self.request.user
        show_deleted = self.request.query_params.get('show_deleted', 'false').lower() == 'true'
        if getattr(self, 'action', None) in ['restore', 'permanent_delete']:
            show_deleted = True
        
        if user.user_type == 'platform_owner':
            queryset = UserDocument.objects.all()
        elif user.user_type in ['admin', 'super_admin']:
            if user.firm:
                queryset = UserDocument.objects.filter(firm=user.firm)
            else:
                queryset = UserDocument.objects.filter(uploaded_by=user)
        elif user.user_type == 'advocate':
            q = Q(uploaded_by=user)
            if user.firm:
                q |= Q(firm=user.firm)
            q |= Q(case__assigned_advocate=user) | Q(case__solo_advocate=user)
            q |= Q(client__assigned_advocate=user)
            queryset = UserDocument.objects.filter(q)
        elif user.user_type == 'client':
            client_profiles = user.client_profiles.all()
            if client_profiles.exists():
                queryset = UserDocument.objects.filter(
                    Q(uploaded_by=user) | Q(client__in=client_profiles) | Q(case__client__in=client_profiles)
                )
            else:
                queryset = UserDocument.objects.filter(uploaded_by=user)
        else:
            queryset = UserDocument.objects.filter(uploaded_by=user)
        
        # Filter by deletion status
        if not show_deleted:
            queryset = queryset.filter(is_deleted=False)
        
        return queryset.distinct()
    
    def get_object(self):
        """Check permissions before returning object"""
        pk = self.kwargs.get('pk')
        try:
            obj = UserDocument.objects.get(pk=pk)
        except UserDocument.DoesNotExist:
            from django.http import Http404
            raise Http404
        
        # Check if user has permission to access this document
        if not self.get_queryset().filter(pk=pk).exists():
            raise PermissionDenied("You do not have permission to access this document.")
        
        return obj
    
    def perform_create(self, serializer):
        """Create document with proper firm assignment and verification status"""
        user = self.request.user
        
        # Determine firm (can be None for solo advocates and their clients)
        firm = None
        if user.user_type in ['super_admin', 'admin', 'advocate', 'paralegal']:
            firm = user.firm  # Can be None for solo advocates
        elif user.user_type == 'client':
            # Try to get firm from client profiles
            client_profile = user.client_profiles.first()
            if client_profile:
                firm = client_profile.firm  # Can be None if client's advocate is solo
            # Fallback: try to get from user's firm field
            elif user.firm:
                firm = user.firm
        
        # Note: firm can be None for solo advocates and their clients - this is valid
        
        # Determine client
        client = None
        if user.user_type == 'client':
            client = user.client_profiles.first()
        else:
            client = serializer.validated_data.get('client')
            if not client and serializer.validated_data.get('case'):
                case_obj = serializer.validated_data.get('case')
                if getattr(case_obj, 'client', None):
                    client = case_obj.client
        
        # Determine verification status
        # Documents uploaded by advocates/admins are auto-verified
        # Documents uploaded by clients need verification
        verification_status = 'pending'
        verified_by = None
        verified_at = None
        
        if user.user_type in ['advocate', 'super_admin', 'admin', 'platform_owner']:
            verification_status = 'verified'
            verified_by = user
            verified_at = timezone.now()
        
        is_in_all_documents = serializer.validated_data.get('is_in_all_documents', True)
        # Client-uploaded documents must NOT be added to Case Filing Pack until verified by an advocate
        if user.user_type == 'client':
            is_in_all_documents = False
            verification_status = 'pending'

        is_in_other_documents = serializer.validated_data.get('is_in_other_documents', False)

        instance = serializer.save(
            uploaded_by=user,
            firm=firm,  # Can be None for solo advocates
            client=client,
            verification_status=verification_status,
            verified_by=verified_by,
            verified_at=verified_at,
            is_in_all_documents=is_in_all_documents,
            is_in_other_documents=is_in_other_documents
        )

        # Trigger background auto-recompilation of Master Filing Pack if this is a verified case document
        case_id = instance.case_id or (getattr(instance, 'case', None) and instance.case.id)
        if case_id and verification_status == 'verified' and not (instance.document_title and 'Master Case Filing Pack' in instance.document_title):
            from .services.pdf_merger import trigger_auto_recompile_master_pack
            trigger_auto_recompile_master_pack(str(case_id), user)
    
    def perform_update(self, serializer):
        """Update document with permission checks"""
        user = self.request.user
        obj = self.get_object()
        
        # Clients are strictly view-only for case documents and annexures
        if user.user_type == 'client':
            raise PermissionDenied("Clients are not permitted to edit case documents or annexures.")
        
        # Advocates, admins, and super_admins can update verification status
        if 'verification_status' in self.request.data:
            if user.user_type not in ['platform_owner', 'super_admin', 'admin', 'advocate']:
                raise PermissionDenied("Only advocates and admins can verify documents.")
            
            # Update verification details
            status_val = self.request.data['verification_status']
            if status_val == 'verified':
                serializer.save(
                    verified_by=user,
                    verified_at=timezone.now(),
                    is_in_all_documents=True
                )
                if obj.case_id and not (obj.document_title and 'Master Case Filing Pack' in obj.document_title):
                    from .services.pdf_merger import trigger_auto_recompile_master_pack
                    trigger_auto_recompile_master_pack(str(obj.case_id), user)
                return
            elif status_val == 'rejected':
                serializer.save(
                    verified_by=user,
                    verified_at=timezone.now(),
                    is_in_all_documents=False
                )
                if obj.case_id and not (obj.document_title and 'Master Case Filing Pack' in obj.document_title):
                    from .services.pdf_merger import trigger_auto_recompile_master_pack
                    trigger_auto_recompile_master_pack(str(obj.case_id), user)
                return
        
        serializer.save()
        if obj.case_id and not (obj.document_title and 'Master Case Filing Pack' in obj.document_title):
            from .services.pdf_merger import trigger_auto_recompile_master_pack
            trigger_auto_recompile_master_pack(str(obj.case_id), user)
    
    def destroy(self, request, *args, **kwargs):
        """
        Soft delete instead of hard delete.
        Allowed for:
        - Platform owners, Admins, Super admins
        - Advocates (for documents in their firm, assigned cases, or uploaded by them)
        - Clients (for documents uploaded by them)
        """
        user = request.user
        document = self.get_object()
        
        if user.user_type == 'advocate':
            can_delete = (
                document.uploaded_by == user or
                (user.firm and document.firm == user.firm) or
                (document.case and (document.case.assigned_advocate == user or document.case.solo_advocate == user))
            )
            if not can_delete:
                raise PermissionDenied("You do not have permission to delete this document.")
        elif user.user_type == 'client':
            if document.uploaded_by != user:
                raise PermissionDenied("You can only delete your own uploaded documents.")
        elif user.user_type not in ['platform_owner', 'super_admin', 'admin']:
            raise PermissionDenied("You do not have permission to delete documents.")
        
        if document.is_deleted:
            return Response(
                {"detail": "Document is already deleted."},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        case_id = document.case_id
        is_master = bool(document.document_title and 'Master Case Filing Pack' in document.document_title)
        document.soft_delete(user)
        
        # Cascade delete any associated PersonalizedTemplate records
        try:
            from .models_templates import PersonalizedTemplate
            pts_to_delete = list(PersonalizedTemplate.objects.filter(generated_document=document))
            for pt in document.source_personalized_templates.all():
                if pt not in pts_to_delete:
                    pts_to_delete.append(pt)
            if case_id and (
                document.document_category == 'personalized_template' or
                'personalized template' in (document.description or '').lower() or
                'imported from word' in (document.description or '').lower()
            ):
                for pt in PersonalizedTemplate.objects.filter(case_id=case_id, title__iexact=(document.document_title or '').strip()):
                    if pt not in pts_to_delete:
                        pts_to_delete.append(pt)
            for pt in pts_to_delete:
                pt.delete()
        except Exception as e:
            logger.error(f"Error cascade deleting personalized templates for document {document.id}: {e}", exc_info=True)

        if case_id and not is_master:
            from .services.pdf_merger import trigger_auto_recompile_master_pack
            trigger_auto_recompile_master_pack(str(case_id), user)

        return Response(
            {"detail": "Document soft-deleted successfully."},
            status=status.HTTP_200_OK
        )
    
    @action(detail=True, methods=['post'])
    def restore(self, request, pk=None):
        """Restore a soft-deleted document"""
        user = request.user
        document = self.get_object()
        
        if user.user_type == 'advocate':
            can_restore = (
                document.uploaded_by == user or
                (user.firm and document.firm == user.firm) or
                (document.case and (document.case.assigned_advocate == user or document.case.solo_advocate == user))
            )
            if not can_restore:
                raise PermissionDenied("You do not have permission to restore this document.")
        elif user.user_type not in ['platform_owner', 'super_admin', 'admin']:
            raise PermissionDenied("You do not have permission to restore documents.")
        
        if not document.is_deleted:
            return Response(
                {"detail": "Document is not deleted."},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        document.restore()
        
        old_manifest = []
        new_manifest = []
        page_mapping = {}
        page_mapping_id = None
        master_url = None
        master_doc = None

        if document.case_id and not (document.document_title and 'Master Case Filing Pack' in document.document_title):
            try:
                master_doc, old_manifest, new_manifest, page_mapping, page_mapping_id = self._sync_filing_pack_manifest_and_mapping(
                    str(document.case_id), user
                )
                if master_doc and master_doc.document_file:
                    try:
                        master_url = request.build_absolute_uri(master_doc.document_file.url)
                    except Exception:
                        master_url = master_doc.document_file.url
            except Exception as e:
                logger.error(f"Error syncing manifest on document restore: {e}", exc_info=True)
                from .services.pdf_merger import trigger_auto_recompile_master_pack
                trigger_auto_recompile_master_pack(str(document.case_id), user)

        return Response({
            "detail": "Document restored successfully.",
            "id": str(document.id),
            "document_title": document.document_title,
            "old_manifest": old_manifest,
            "new_manifest": new_manifest,
            "page_mapping": page_mapping,
            "page_mapping_id": page_mapping_id,
            "master_url": master_url,
            "updated_at": master_doc.updated_at.isoformat() if master_doc and master_doc.updated_at else None
        }, status=status.HTTP_200_OK)
    
    @action(detail=True, methods=['post', 'delete'], url_path='permanent-delete')
    def permanent_delete(self, request, pk=None):
        """Permanently delete a document (hard delete) from database and storage"""
        user = request.user
        document = self.get_object()
        
        if user.user_type == 'advocate':
            can_delete = (
                document.uploaded_by == user or
                (user.firm and document.firm == user.firm) or
                (document.case and (document.case.assigned_advocate == user or document.case.solo_advocate == user))
            )
            if not can_delete:
                raise PermissionDenied("You do not have permission to permanently delete this document.")
        elif user.user_type == 'client':
            if document.uploaded_by != user:
                raise PermissionDenied("You can only permanently delete your own uploaded documents.")
        elif user.user_type not in ['platform_owner', 'super_admin', 'admin']:
            raise PermissionDenied("You do not have permission to permanently delete documents.")
        
        case_id = document.case_id
        doc_id = str(document.id)
        doc_title = document.document_title or "Document"
        is_master = bool(document.document_title and 'Master Case Filing Pack' in document.document_title)

        # Cascade delete any associated PersonalizedTemplate records
        try:
            from .models_templates import PersonalizedTemplate
            pts_to_delete = list(PersonalizedTemplate.objects.filter(generated_document=document))
            for pt in document.source_personalized_templates.all():
                if pt not in pts_to_delete:
                    pts_to_delete.append(pt)
            if case_id and (
                document.document_category == 'personalized_template' or
                'personalized template' in (document.description or '').lower() or
                'imported from word' in (document.description or '').lower()
            ):
                for pt in PersonalizedTemplate.objects.filter(case_id=case_id, title__iexact=(document.document_title or '').strip()):
                    if pt not in pts_to_delete:
                        pts_to_delete.append(pt)
            for pt in pts_to_delete:
                pt.delete()
        except Exception as e:
            logger.error(f"Error cascade deleting personalized templates for document {document.id}: {e}", exc_info=True)

        # Delete physical file from storage if present
        try:
            if document.document_file and document.document_file.name:
                document.document_file.delete(save=False)
        except Exception as e:
            logger.warning(f"Could not delete physical file for document {doc_id}: {e}")

        # Hard delete document from database
        document.delete()

        if case_id and not is_master:
            try:
                from .services.pdf_merger import trigger_auto_recompile_master_pack
                trigger_auto_recompile_master_pack(str(case_id), user)
            except Exception as e:
                logger.error(f"Error triggering auto recompile after permanent delete: {e}", exc_info=True)

        return Response(
            {"detail": "Document permanently deleted.", "id": doc_id, "document_title": doc_title},
            status=status.HTTP_200_OK
        )
    
    @staticmethod
    def _court_form_row(f, request):
        form_title = getattr(f.template, 'name', f"Court Form #{str(f.id)[:8]}") if getattr(f, 'template', None) else f"Court Form #{str(f.id)[:8]}"
        pdf_url = None
        if f.generated_pdf and f.generated_pdf.name:
            try:
                pdf_url = request.build_absolute_uri(f.generated_pdf.url)
            except Exception:
                pdf_url = f.generated_pdf.url

        f_annex = getattr(f, 'annexure', '') or ''
        if not f_annex and f.field_values and isinstance(f.field_values, dict):
            f_annex = str(f.field_values.get('annexure_no', '') or f.field_values.get('annexure', '') or '').strip()

        return {
            'id': str(f.id),
            'document_title': form_title,
            'document_type': 'court_form',
            'document_type_display': 'Court Form',
            'document_category': 'court_form',
            'is_court_form': True,
            'item_type': 'court_form',
            'document_file': f.generated_pdf.name if f.generated_pdf else None,
            'file_url': pdf_url,
            'verification_status': 'verified',
            'uploaded_by_name': f.created_by.get_full_name() if f.created_by else 'System / Form',
            'uploaded_at': f.created_at.isoformat() if hasattr(f, 'created_at') and f.created_at else timezone.now().isoformat(),
            'custom_sequence': getattr(f, 'custom_sequence', 0) or 0,
            'annexure': f_annex,
            'description': getattr(f, 'description', '') or '',
            'is_in_all_documents': f.is_in_filing_pack,
            'is_in_other_documents': not f.is_in_filing_pack,
            'is_deleted': False,
            'version': 1,
        }

    @action(detail=False, methods=['get'])
    def by_case(self, request):
        """Get documents for a specific case with permissions check"""
        case_id = request.query_params.get('case_id')
        
        if not case_id:
            return Response(
                {"detail": "case_id parameter is required."},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Get case to check permissions
        from cases.models import Case
        try:
            case = Case.objects.get(id=case_id)
        except Case.DoesNotExist:
            raise NotFound("Case not found.")
        
        user = request.user
        
        # Permission check
        has_permission = False
        
        if user.user_type == 'platform_owner':
            has_permission = True
        elif user.user_type in ['super_admin', 'admin']:
            # Admins can see cases in their firm
            has_permission = case.firm == user.firm
        elif user.user_type == 'advocate':
            # Advocates can see their assigned cases
            if case.firm:
                has_permission = case.assigned_advocate == user and case.firm == user.firm
            else:
                has_permission = case.solo_advocate == user
        elif user.user_type == 'client':
            # Clients can see their own cases
            # Use filter().exists() to check if the case's client matches any of the user's profiles, or email/user_account matches
            has_permission = (
                user.client_profiles.filter(id=case.client_id).exists() or
                bool(case.client and case.client.user_account_id == user.id) or
                bool(case.client and case.client.email and case.client.email.strip().lower() == user.email.strip().lower())
            )
        
        if not has_permission:
            raise PermissionDenied("You do not have permission to access this case.")
        
        # Return documents for this case:
        # If section == 'other', return documents in Other Documents tab.
        # Otherwise return documents in All Documents tab (with single Master PDF pinned at top).
        section = request.query_params.get('section', 'all')
        if section == 'deleted':
            queryset = UserDocument.objects.filter(
                case_id=case_id,
                is_deleted=True
            ).exclude(
                document_title__icontains="Master Case Filing Pack"
            ).exclude(
                document_title__icontains='.ltproj'
            ).exclude(
                document_file__icontains='.ltproj'
            ).order_by('-deleted_at', '-updated_at')
            serializer = self.get_serializer(queryset, many=True)
            return Response(serializer.data)
        elif section == 'other':
            queryset = UserDocument.objects.filter(
                case_id=case_id,
                is_deleted=False,
                is_in_other_documents=True
            ).exclude(
                document_title__icontains='.ltproj'
            ).exclude(
                document_file__icontains='.ltproj'
            ).order_by('-uploaded_at')
            from .models_templates import FilledCourtForm
            forms = FilledCourtForm.objects.filter(case_id=case_id, is_in_filing_pack=False).select_related('template', 'created_by')
            rows = [dict(row, is_court_form=False) for row in self.get_serializer(queryset, many=True).data]
            rows.extend(self._court_form_row(form, request) for form in forms)
            return Response(sorted(rows, key=lambda row: row['uploaded_at'], reverse=True))
        else:
            # 1. Fetch single canonical Master Case Filing Pack
            master_docs = list(UserDocument.objects.filter(
                case_id=case_id,
                is_deleted=False,
                is_in_all_documents=True,
                document_title__icontains="Master Case Filing Pack"
            ).order_by('-updated_at', '-uploaded_at'))

            master_doc = None
            if master_docs:
                master_doc = master_docs[0]
                # Clean up any duplicate master documents if multiple exist
                if len(master_docs) > 1:
                    for dup in master_docs[1:]:
                        dup.delete()

            master_doc_data = self.get_serializer(master_doc).data if master_doc else None

            # 2. Fetch Filled Court Forms for this case (exclude drafts - only finalized forms appear in All Documents)
            filled_forms, other_docs = self._filing_pack_sources(case_id)
            form_items = [self._court_form_row(f, request) for f in filled_forms]

            # 3. Fetch other regular documents in All Documents (only verified documents, excluding master, .ltproj drafts, and unverified requests)
            other_docs_data = self.get_serializer(other_docs, many=True).data
            for d in other_docs_data:
                d['is_court_form'] = False
                d['item_type'] = 'document'
                desc = (d.get('description') or '').lower()
                doc_cat = d.get('document_category') or ''
                doc_t = d.get('document_type') or ''
                disp = d.get('document_type_display') or ''
                is_pt = (
                    doc_cat == 'personalized_template' or
                    doc_t == 'personalized_document' or
                    'personalized' in disp.lower() or
                    'personalized template' in desc or
                    'imported from word' in desc
                )
                if is_pt:
                    d['is_personalized_document'] = True
                    if doc_t in ['other', 'custom', 'personalized_document', ''] or disp in ['Other Document', 'Other', '']:
                        d['document_type_display'] = 'Personalized Document'

            # If no Master PDF exists yet, but this case has at least 1 document or court form,
            # automatically generate the initial Master PDF on demand (self-healing)
            if not master_doc and (filled_forms.exists() or other_docs):
                try:
                    from .services.pdf_merger import generate_merged_case_filing_pdf
                    master_doc = generate_merged_case_filing_pdf(str(case_id), request.user)
                    if master_doc:
                        master_doc_data = self.get_serializer(master_doc).data
                except Exception as e:
                    logger.error(f"Error auto-generating initial master PDF for case {case_id}: {e}", exc_info=True)

            # Use the same positions, hierarchy and ranges as Reorder Filing Index.
            details = {str(row['id']): row for row in form_items + other_docs_data}
            index = self._filing_pack_index(filled_forms, other_docs, master_doc)
            result = []
            if master_doc_data:
                if index:
                    master_doc_data.update(start_page=1, end_page=index[-1]['end_page'])
                result.append(master_doc_data)
            depths = {'INDEX': 0}
            for item in index:
                row = details[item['id']]
                parent = item['bookmark_parent_id']
                depth = depths.get(parent, -1) + 1
                depths[item['id']] = depth
                row.update(
                    order_index=item['order_index'], bookmark_parent_id=parent, bookmark_depth=depth,
                    start_page=item['start_page'], end_page=item['end_page'],
                )
                result.append(row)
            return Response(result)

    @action(detail=True, methods=['post'], url_path='move-to-other')
    def move_to_other(self, request, pk=None):
        """Move document from All Documents to Other Documents"""
        document = self.get_object()
        document.is_in_all_documents = False
        document.is_in_other_documents = True
        document.is_copied = False
        document.save()
        if document.case_id:
            from .services.pdf_merger import trigger_auto_recompile_master_pack
            trigger_auto_recompile_master_pack(str(document.case_id), request.user)
        return Response({"detail": "Document moved to Other Documents successfully."}, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='copy-to-other')
    def copy_to_other(self, request, pk=None):
        """Copy document from All Documents to Other Documents"""
        document = self.get_object()
        copy_doc = UserDocument.objects.create(
            uploaded_by=request.user,
            firm=document.firm,
            client=document.client,
            case=document.case,
            document_type=document.document_type,
            document_category=document.document_category,
            document_title=f"{document.document_title or 'Document'} (Copy)",
            document_number=document.document_number,
            document_file=document.document_file,
            description=document.description,
            verification_status=document.verification_status,
            verified_by=document.verified_by,
            verified_at=document.verified_at,
            is_in_all_documents=False,
            is_in_other_documents=True,
            is_copied=True
        )
        serializer = self.get_serializer(copy_doc)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], url_path='move-to-all')
    def move_to_all(self, request, pk=None):
        """Move document from Other Documents back to All Documents"""
        document = self.get_object()
        document.is_in_all_documents = True
        document.is_in_other_documents = False
        document.is_copied = False
        document.save()
        if document.case_id:
            from .services.pdf_merger import trigger_auto_recompile_master_pack
            trigger_auto_recompile_master_pack(str(document.case_id), request.user)
        return Response({"detail": "Document moved back to All Documents successfully."}, status=status.HTTP_200_OK)
    
    @action(detail=False, methods=['get'])
    def by_type(self, request):
        """Get documents by document type"""
        doc_type = request.query_params.get('type')
        
        if not doc_type:
            return Response(
                {"detail": "type parameter is required."},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        queryset = self.get_queryset().filter(document_type=doc_type)
        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)
    
    @action(detail=False, methods=['get'])
    def deleted(self, request):
        """Get all soft-deleted documents (admin only)"""
        user = request.user
        
        if user.user_type not in ['platform_owner', 'super_admin', 'admin']:
            raise PermissionDenied("Only admins can view deleted documents.")
        
        queryset = self.get_queryset().filter(is_deleted=True)
        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)
    
    @action(detail=False, methods=['get'])
    def user_documents(self, request):
        """
        Get documents for a specific user (for profile detail pages).
        
        Visibility rules:
        - Platform Owner: Can see ALL users' documents from any firm
        - Firm Admin: Can see documents of Advocates, Paralegals, and Clients within their firm
        - Advocate: Can see Client documents ONLY if that client is assigned to them through a case
        - Paralegal: Can see only their own documents
        - Client: Can see only their own documents
        """
        user = request.user
        target_user_id = request.query_params.get('user_id')
        
        if not target_user_id:
            return Response(
                {"detail": "user_id parameter is required."},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Get the target user
        from accounts.models import CustomUser
        try:
            target_user = CustomUser.objects.get(id=target_user_id)
        except CustomUser.DoesNotExist:
            return Response(
                {"detail": "User not found."},
                status=status.HTTP_404_NOT_FOUND
            )
        
        # Base queryset for target user's documents
        queryset = UserDocument.objects.filter(
            uploaded_by=target_user,
            is_deleted=False
        )
        
        # Permission checks
        if user.user_type == 'platform_owner':
            # Platform owner can see all documents
            pass
        
        elif user.user_type in ['super_admin', 'admin']:
            # Firm admin can see documents of users in their firm
            # Skip check if either user has no firm (solo advocate case)
            if user.firm and target_user.firm and target_user.firm != user.firm:
                raise PermissionDenied("You can only view documents of users in your firm.")
            
            # Can see documents of advocates, paralegals, and clients
            if target_user.user_type not in ['advocate', 'paralegal', 'client']:
                raise PermissionDenied("You cannot view documents of this user type.")
        
        elif user.user_type == 'advocate':
            # Advocate can only see client documents if client is assigned to them
            if target_user.user_type == 'client':
                # Check if this client is assigned to the advocate
                client_profiles = target_user.client_profiles.all()
                if client_profiles.exists():
                    # Check if advocate has any cases with these client profiles OR any profile is directly assigned
                    from cases.models import Case
                    has_case = Case.objects.filter(
                        client__in=client_profiles,
                        assigned_advocate=user
                    ).exists()
                    
                    # Also check if any client profile is directly assigned to this advocate
                    is_assigned = client_profiles.filter(assigned_advocate=user).exists()
                    
                    if not (has_case or is_assigned):
                        raise PermissionDenied("You can only view documents of clients assigned to you.")
                else:
                    raise PermissionDenied("Client profile not found.")
            else:
                # Advocates cannot view documents of other user types
                raise PermissionDenied("You can only view documents of your assigned clients.")
        
        else:
            # Paralegal and Client can only see their own documents
            if target_user.id != user.id:
                raise PermissionDenied("You can only view your own documents.")
        
        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    @action(detail=False, methods=['post'], url_path='generate-merged-pdf')
    def generate_merged_pdf(self, request):
        """
        Generates a master compiled PDF filing pack containing all case documents, photos, and court forms.
        """
        case_id = request.data.get('case_id') or request.query_params.get('case_id')
        if not case_id:
            return Response({"detail": "case_id is required."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            from .services.pdf_merger import generate_merged_case_filing_pdf
            master_doc = generate_merged_case_filing_pdf(case_id, user=request.user)
            serializer = UserDocumentSerializer(master_doc, context={'request': request})
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        except Exception as e:
            print(f"Error generating merged PDF: {e}")
            import traceback
            traceback.print_exc()
            return Response({"detail": f"Failed to generate merged PDF: {str(e)}"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    @action(detail=False, methods=['get'], url_path='filing-pack-items')
    def filing_pack_items(self, request):
        """
        Returns all compilation items (Court Forms + Evidence Documents) for a case in their current sequence order.
        """
        case_id = request.query_params.get('case_id')
        if not case_id:
            return Response({"detail": "case_id is required."}, status=status.HTTP_400_BAD_REQUEST)

        master_doc = UserDocument.objects.filter(
            case_id=case_id,
            is_deleted=False,
            is_in_all_documents=True,
            document_title__icontains="Master Case Filing Pack"
        ).order_by('-updated_at').first()

        forms, docs = self._filing_pack_sources(case_id)
        return Response(self._filing_pack_index(forms, docs, master_doc))

    @staticmethod
    def _filing_pack_sources(case_id):
        from .models_templates import FilledCourtForm

        forms = FilledCourtForm.objects.filter(case_id=case_id, is_in_filing_pack=True).exclude(status='draft').select_related('template', 'created_by').order_by('created_at')
        docs = UserDocument.objects.filter(
            case_id=case_id,
            is_deleted=False,
            is_in_all_documents=True,
            verification_status='verified'
        ).exclude(
            document_title__icontains="Master Case Filing Pack"
        ).exclude(
            document_title__icontains=".ltproj"
        ).exclude(
            document_file__icontains=".ltproj"
        ).exclude(
            fulfills_request__status__in=['pending', 'uploaded', 'rejected']
        ).order_by('uploaded_at')
        return forms, docs

    @staticmethod
    def _filing_pack_index(forms, docs, master_doc):
        import json

        manifest_map = {}
        if master_doc and master_doc.verification_notes:
            try:
                parsed = json.loads(master_doc.verification_notes)
                manifest_items = parsed if isinstance(parsed, list) else parsed.get('manifest_json', parsed.get('manifest', []))
                for m in manifest_items:
                    if m.get('id'):
                        manifest_map[str(m['id'])] = m
            except Exception:
                pass

        # 1. Filled Court Forms (only finalized forms are part of the filing pack)
        form_list = []
        for f in forms:
            form_name = getattr(f.template, 'name', f"Court Form #{str(f.id)[:8]}") if getattr(f, 'template', None) else f"Court Form #{str(f.id)[:8]}"
            m_info = manifest_map.get(str(f.id), {})
            page_count = m_info.get('page_count', 1)

            f_annex = getattr(f, 'annexure', '') or ''
            if not f_annex and f.field_values and isinstance(f.field_values, dict):
                f_annex = str(f.field_values.get('annexure_no', '') or '').strip()

            f_bg = getattr(f, 'bookmark_group', '') or ''
            from .services.pdf_merger import parse_bookmark_group
            f_parent_id, f_b, f_i, f_u = parse_bookmark_group(f_bg)

            form_list.append({
                'id': str(f.id),
                'type': 'court_form',
                'title': form_name,
                'type_display': 'Court Form',
                'format': 'FORM',
                'sequence': getattr(f, 'custom_sequence', 0) or 0,
                'annexure': f_annex,
                'document_date': f.document_date.isoformat() if getattr(f, 'document_date', None) else '',
                'bookmark_group': f_bg,
                'parent_id': f_parent_id,
                'is_bold': f_b,
                'is_italic': f_i,
                'is_underline': f_u,
                'page_count': page_count,
                'created_at': f.created_at.isoformat() if hasattr(f, 'created_at') and f.created_at else ''
            })

        # 2. Case Documents (PDFs & Photos) - only verified documents are included in the filing pack
        doc_list = []
        for d in docs:
            import os
            file_ext = os.path.splitext(d.document_file.name)[1].lower() if d.document_file else ''
            item_type = 'PDF'
            if file_ext in ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']:
                item_type = 'PHOTO'
            elif file_ext in ['.doc', '.docx', '.txt']:
                item_type = 'DOC'
            elif file_ext in ['.pdf']:
                item_type = 'PDF'
            elif file_ext:
                item_type = file_ext.replace('.', '').upper()
            else:
                item_type = 'FILE'

            m_info = manifest_map.get(str(d.id), {})
            page_count = m_info.get('page_count')
            if page_count is None:
                if item_type == 'PHOTO':
                    page_count = 1
                elif item_type == 'PDF' and d.document_file:
                    try:
                        from pypdf import PdfReader
                        d.document_file.open('rb')
                        reader = PdfReader(d.document_file)
                        page_count = len(reader.pages)
                        d.document_file.close()
                    except Exception:
                        page_count = 1
                else:
                    page_count = 1

            d_bg = getattr(d, 'bookmark_group', '') or ''
            from .services.pdf_merger import parse_bookmark_group, encode_bookmark_group
            d_parent_id, d_b, d_i, d_u = parse_bookmark_group(d_bg)
            if not d_parent_id and getattr(d, 'parent_document_id', None):
                d_parent_id = str(d.parent_document_id)

            doc_list.append({
                'id': str(d.id),
                'type': 'document',
                'title': d.document_title or 'Untitled Document',
                'type_display': d.get_document_type_display() if hasattr(d, 'get_document_type_display') else d.document_type,
                'format': item_type,
                'sequence': getattr(d, 'custom_sequence', 0) or 0,
                'annexure': getattr(d, 'annexure', '') or '',
                'document_date': d.document_date.isoformat() if getattr(d, 'document_date', None) else '',
                'bookmark_group': d_bg,
                'parent_id': d_parent_id,
                'is_bold': d_b,
                'is_italic': d_i,
                'is_underline': d_u,
                'page_count': page_count,
                'created_at': d.uploaded_at.isoformat() if d.uploaded_at else ''
            })

        all_items = form_list + doc_list
        has_custom = any(item['sequence'] > 0 for item in all_items)
        if has_custom:
            sorted_items = sorted(
                all_items,
                key=lambda x: (
                    x['sequence'] if x['sequence'] > 0 else 999990,
                    x['created_at']
                )
            )
        else:
            sorted_items = form_list + doc_list

        from .services.pdf_merger import filing_page_order
        sorted_items = filing_page_order(sorted_items)
        # Page ranges and bookmark positions follow the compiled page order.
        total_items = len(sorted_items)
        cover_page_count = 1 if total_items <= 10 else (2 if total_items <= 25 else 3)
        known_starts = [m['start_page'] for m in manifest_map.values() if isinstance(m.get('start_page'), int) and m['start_page'] > 1]
        current_page = min(known_starts, default=cover_page_count + 1)

        for idx, itm in enumerate(sorted_items, 1):
            itm['bookmark_order'] = idx - 1
            itm['order_index'] = idx
            p_count = max(1, itm.get('page_count') or 1)
            itm['page_count'] = p_count
            itm['start_page'] = current_page
            itm['end_page'] = current_page + p_count - 1
            current_page += p_count

        return sorted_items

    @staticmethod
    def _migrate_draft_versions_background(case_id, page_mapping, page_mapping_id, old_manifest=None, new_manifest=None):
        if not page_mapping and not new_manifest:
            return
        from .services.pdf_merger import migrate_draft_versions_background
        migrate_draft_versions_background(case_id, page_mapping, page_mapping_id, old_manifest=old_manifest, new_manifest=new_manifest)

    @classmethod
    def _sync_filing_pack_manifest_and_mapping(cls, case_id, user=None):
        from .models_templates import FilledCourtForm
        from cases.models import Case
        import json
        import uuid
        from django.utils import timezone
        from .services.pdf_merger import compute_filing_pack_page_mapping, trigger_auto_recompile_master_pack, migrate_draft_versions_background

        case_obj = Case.objects.filter(id=case_id).first()
        if not case_obj:
            return None, [], [], {}, None

        old_master = UserDocument.objects.filter(
            case_id=case_id,
            is_deleted=False,
            document_title__icontains="Master Case Filing Pack"
        ).order_by('-updated_at').first()

        old_manifest = []
        if old_master and old_master.verification_notes:
            try:
                parsed = json.loads(old_master.verification_notes)
                if isinstance(parsed, list):
                    old_manifest = parsed
                elif isinstance(parsed, dict):
                    old_manifest = parsed.get('manifest_json', parsed.get('manifest', []))
            except Exception:
                old_manifest = []

        manifest_page_counts = {str(m.get('id')): int(m.get('page_count') or 1) for m in old_manifest if m.get('id')}

        filled_forms = list(FilledCourtForm.objects.filter(case_id=case_id, is_in_filing_pack=True).exclude(status='draft').order_by('created_at'))
        docs = list(UserDocument.objects.filter(
            case_id=case_id,
            is_deleted=False,
            is_in_all_documents=True,
            verification_status='verified'
        ).exclude(
            document_title__icontains="Master Case Filing Pack"
        ).exclude(
            document_title__icontains=".ltproj"
        ).exclude(
            document_file__icontains=".ltproj"
        ).exclude(
            fulfills_request__status__in=['pending', 'uploaded', 'rejected']
        ).order_by('uploaded_at'))

        all_items = []
        for f in filled_forms:
            form_title = getattr(f.template, 'name', f"Court Form #{str(f.id)[:8]}") if getattr(f, 'template', None) else f"Court Form #{str(f.id)[:8]}"
            p_count = manifest_page_counts.get(str(f.id), 1)
            f_annex = getattr(f, 'annexure', '') or ''
            if not f_annex and f.field_values and isinstance(f.field_values, dict):
                f_annex = str(f.field_values.get('annexure_no', '') or '').strip()

            all_items.append({
                'id': str(f.id),
                'title': form_title,
                'item_type': 'court_form',
                'sequence': int(getattr(f, 'custom_sequence', 0) or 0),
                'annexure': f_annex,
                'bookmark_group': f.bookmark_group,
                'created_sort_key': f.created_at.isoformat() if hasattr(f, 'created_at') and f.created_at else '',
                'page_count': max(1, p_count)
            })

        for d in docs:
            import os
            file_ext = os.path.splitext(d.document_file.name)[1].lower() if d.document_file else ''
            p_count = manifest_page_counts.get(str(d.id))
            if p_count is None:
                if file_ext in ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']:
                    p_count = 1
                elif file_ext in ['.pdf'] and d.document_file:
                    try:
                        from pypdf import PdfReader
                        d.document_file.open('rb')
                        r = PdfReader(d.document_file)
                        p_count = len(r.pages)
                        d.document_file.close()
                    except Exception:
                        p_count = 1
                else:
                    p_count = 1
            all_items.append({
                'id': str(d.id),
                'title': d.document_title or 'Untitled Document',
                'item_type': 'document',
                'sequence': int(getattr(d, 'custom_sequence', 0) or 0),
                'annexure': getattr(d, 'annexure', '') or '',
                'bookmark_group': d.bookmark_group,
                'created_sort_key': d.uploaded_at.isoformat() if d.uploaded_at else '',
                'page_count': max(1, p_count)
            })

        has_custom = any(int(item.get('sequence', 0) or 0) > 0 for item in all_items)
        if has_custom:
            sorted_items = sorted(
                all_items,
                key=lambda x: (
                    int(x.get('sequence') or 0) if int(x.get('sequence') or 0) > 0 else 999990,
                    x.get('created_sort_key', '')
                )
            )
        else:
            sorted_items = all_items

        from .services.pdf_merger import filing_page_order
        sorted_items = filing_page_order(sorted_items)
        total_items = len(sorted_items)
        existing_cover_pages = (int(old_manifest[0].get('start_page', 2) or 2) - 1) if (old_manifest and len(old_manifest) > 0 and old_manifest[0].get('start_page') and int(old_manifest[0].get('start_page', 0) or 0) > 1) else None
        cover_page_count = existing_cover_pages if existing_cover_pages is not None else (1 if total_items <= 10 else (2 if total_items <= 25 else 3))
        current_page = cover_page_count + 1

        new_manifest = []
        for itm in sorted_items:
            pc = itm['page_count']
            new_manifest.append({
                'id': str(itm['id']),
                'title': itm['title'],
                'item_type': itm['item_type'],
                'annexure': itm.get('annexure', ''),
                'start_page': current_page,
                'page_count': pc,
                'end_page': current_page + pc - 1
            })
            current_page += pc

        page_mapping = compute_filing_pack_page_mapping(old_manifest, new_manifest)
        page_mapping_id = str(uuid.uuid4()) if page_mapping else None

        now = timezone.now()
        master_title = f"Master Case Filing Pack ({case_obj.case_title})"
        uploader = user or case_obj.assigned_advocate or case_obj.solo_advocate

        master_doc = old_master
        if not master_doc:
            master_doc, _ = UserDocument.objects.get_or_create(
                case_id=case_id,
                document_title=master_title,
                defaults={
                    'document_type': 'drafting',
                    'document_category': 'case_filing_pack',
                    'uploaded_by': uploader,
                    'verification_status': 'verified',
                    'is_in_all_documents': True,
                    'is_in_other_documents': False,
                    'is_deleted': False
                }
            )

        master_doc.verification_notes = json.dumps({
            'manifest': new_manifest,
            'manifest_json': new_manifest,
            'last_page_mapping': page_mapping,
            'last_page_mapping_id': page_mapping_id,
            'is_recompiling': True,
        })
        master_doc.updated_at = now
        master_doc.save(update_fields=['verification_notes', 'updated_at'])

        if page_mapping or new_manifest:
            migrate_draft_versions_background(case_id, page_mapping, page_mapping_id, old_manifest=old_manifest, new_manifest=new_manifest)

        trigger_auto_recompile_master_pack(str(case_id), user)

        return master_doc, old_manifest, new_manifest, page_mapping, page_mapping_id


    @action(detail=False, methods=['post'], url_path='reorder-filing-pack')
    def reorder_filing_pack(self, request):
        """
        Saves custom display sequence for all items in the filing pack and recompiles the Master PDF.
        """
        if request.user.user_type == 'client':
            return Response(
                {"detail": "Clients are not permitted to reorder the case filing pack or edit annexures."},
                status=status.HTTP_403_FORBIDDEN
            )

        case_id = request.data.get('case_id')
        ordered_items = request.data.get('ordered_items', [])
        if not case_id:
            return Response({"detail": "case_id is required."}, status=status.HTTP_400_BAD_REQUEST)

        from .models_templates import FilledCourtForm
        from django.db import transaction

        order_saved = False
        try:
            with transaction.atomic():
                from cases.models import Case
                case_obj = Case.objects.get(id=case_id)

                # Apply staged nesting together with sequence and annexure edits.
                changed_parents = {
                    item['id']: item['new_bookmark_parent']
                    for item in ordered_items
                    if isinstance(item, dict) and 'new_bookmark_parent' in item and item.get('id')
                }
                parent_updates = {}
                if changed_parents:
                    from .services.pdf_merger import encode_bookmark_group, filing_bookmark_order, parse_bookmark_group
                    ids = [item['id'] for item in ordered_items if isinstance(item, dict) and item.get('id')]
                    docs = UserDocument.objects.select_for_update().filter(case_id=case_id, id__in=ids)
                    forms = FilledCourtForm.objects.select_for_update().filter(case_id=case_id, id__in=ids).prefetch_related('template')
                    documents = {str(doc.id): doc for doc in docs}
                    records = {**documents, **{str(form.id): form for form in forms}}
                    rows = [
                        {'id': key, 'bookmark_group': records[key].bookmark_group,
                         'title': records[key].document_title if key in documents else getattr(records[key].template, 'name', '')}
                        for key in ids if key in records
                    ]
                    parents = {row['id']: parent for _, row, parent in filing_bookmark_order(rows)}
                    for key, parent in changed_parents.items():
                        if key not in parents or (parent not in (None, 'INDEX') and parent not in parents):
                            return Response({'detail': 'A selected bookmark is no longer available.'}, status=400)
                        parents[key] = parent
                    for key in changed_parents:
                        ancestor = parents[key]
                        seen = {key}
                        while ancestor in parents:
                            if ancestor in seen:
                                return Response({'detail': 'A bookmark cannot be nested under itself or its descendants.'}, status=400)
                            seen.add(ancestor)
                            ancestor = parents[ancestor]
                        _, bold, italic, underline = parse_bookmark_group(records[key].bookmark_group)
                        parent = parents[key]
                        parent_updates[key] = {'bookmark_group': encode_bookmark_group(parent, bold, italic, underline)}
                        if key in documents:
                            parent_updates[key]['parent_document_id'] = parent if parent in documents else None

                for seq, item in enumerate(ordered_items, 1):
                    item_id = item.get('id') if isinstance(item, dict) else item
                    item_type = item.get('type') if isinstance(item, dict) else None
                    if not item_id:
                        continue

                    try:
                        target_seq = int(item.get('sequence', seq) if isinstance(item, dict) else seq)
                    except (ValueError, TypeError):
                        target_seq = seq

                    update_kwargs = {'custom_sequence': target_seq}
                    if isinstance(item, dict) and 'annexure' in item:
                        update_kwargs['annexure'] = str(item.get('annexure') or '').strip()
                    if isinstance(item, dict) and 'bookmark_group' in item:
                        update_kwargs['bookmark_group'] = str(item.get('bookmark_group') or '').strip()
                    if isinstance(item, dict) and 'document_date' in item and item.get('document_date'):
                        update_kwargs['document_date'] = item.get('document_date')

                    update_kwargs.update(parent_updates.get(item_id, {}))

                    if item_type == 'court_form':
                        FilledCourtForm.objects.filter(id=item_id, case_id=case_id).update(**update_kwargs)
                    elif item_type == 'document':
                        UserDocument.objects.filter(id=item_id, case_id=case_id).update(**update_kwargs)
                    else:
                        c_cnt = FilledCourtForm.objects.filter(id=item_id, case_id=case_id).update(**update_kwargs)
                        if not c_cnt:
                            UserDocument.objects.filter(id=item_id, case_id=case_id).update(**update_kwargs)

                # Capture old manifest before deriving new manifest
                old_master = UserDocument.objects.filter(
                    case_id=case_id,
                    is_deleted=False,
                    document_title__icontains="Master Case Filing Pack"
                ).order_by('-updated_at').first()
                
                old_manifest = []
                if old_master and old_master.verification_notes:
                    try:
                        import json
                        parsed = json.loads(old_master.verification_notes)
                        if isinstance(parsed, list):
                            old_manifest = parsed
                        elif isinstance(parsed, dict):
                            old_manifest = parsed.get('manifest_json', parsed.get('manifest', []))
                    except Exception:
                        old_manifest = []

                # Build lookup of known page counts from old manifest and incoming ordered items
                manifest_page_counts = {str(m.get('id')): int(m.get('page_count') or 1) for m in old_manifest if m.get('id')}
                for itm in ordered_items:
                    if isinstance(itm, dict) and itm.get('id') and itm.get('page_count'):
                        try:
                            manifest_page_counts[str(itm['id'])] = max(1, int(itm['page_count']))
                        except (ValueError, TypeError):
                            pass

                # Fetch all filing pack forms and documents (excluding drafts)
                filled_forms = list(FilledCourtForm.objects.filter(case_id=case_id, is_in_filing_pack=True).exclude(status='draft').order_by('created_at'))
                docs = list(UserDocument.objects.filter(
                    case_id=case_id,
                    is_deleted=False,
                    is_in_all_documents=True,
                    verification_status='verified'
                ).exclude(
                    document_title__icontains="Master Case Filing Pack"
                ).exclude(
                    document_title__icontains=".ltproj"
                ).exclude(
                    document_file__icontains=".ltproj"
                ).exclude(
                    fulfills_request__status__in=['pending', 'uploaded', 'rejected']
                ).order_by('uploaded_at'))

                all_items = []
                for f in filled_forms:
                    form_title = getattr(f.template, 'name', f"Court Form #{str(f.id)[:8]}") if getattr(f, 'template', None) else f"Court Form #{str(f.id)[:8]}"
                    p_count = manifest_page_counts.get(str(f.id))
                    if p_count is None:
                        p_count = 1
                    f_annex = getattr(f, 'annexure', '') or ''
                    if not f_annex and f.field_values and isinstance(f.field_values, dict):
                        f_annex = str(f.field_values.get('annexure_no', '') or '').strip()

                    all_items.append({
                        'id': str(f.id),
                        'title': form_title,
                        'item_type': 'court_form',
                        'sequence': int(getattr(f, 'custom_sequence', 0) or 0),
                        'annexure': f_annex,
                        'bookmark_group': f.bookmark_group,
                        'created_sort_key': f.created_at.isoformat() if hasattr(f, 'created_at') and f.created_at else '',
                        'page_count': max(1, p_count)
                    })

                for d in docs:
                    import os
                    file_ext = os.path.splitext(d.document_file.name)[1].lower() if d.document_file else ''
                    p_count = manifest_page_counts.get(str(d.id))
                    if p_count is None:
                        if file_ext in ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']:
                            p_count = 1
                        elif file_ext in ['.pdf'] and d.document_file:
                            try:
                                from pypdf import PdfReader
                                d.document_file.open('rb')
                                r = PdfReader(d.document_file)
                                p_count = len(r.pages)
                                d.document_file.close()
                            except Exception:
                                p_count = 1
                        else:
                            p_count = 1
                    all_items.append({
                        'id': str(d.id),
                        'title': d.document_title or 'Untitled Document',
                        'item_type': 'document',
                        'sequence': int(getattr(d, 'custom_sequence', 0) or 0),
                        'annexure': getattr(d, 'annexure', '') or '',
                        'bookmark_group': d.bookmark_group,
                        'created_sort_key': d.uploaded_at.isoformat() if d.uploaded_at else '',
                        'page_count': max(1, p_count)
                    })

                has_custom = any(int(item.get('sequence', 0) or 0) > 0 for item in all_items)
                if has_custom:
                    sorted_items = sorted(
                        all_items,
                        key=lambda x: (
                            int(x.get('sequence') or 0) if int(x.get('sequence') or 0) > 0 else 999990,
                            x.get('created_sort_key', '')
                        )
                    )
                else:
                    sorted_items = all_items

                from .services.pdf_merger import filing_page_order
                sorted_items = filing_page_order(sorted_items)
                total_items = len(sorted_items)
                existing_cover_pages = (int(old_manifest[0].get('start_page', 2) or 2) - 1) if (old_manifest and len(old_manifest) > 0 and old_manifest[0].get('start_page') and int(old_manifest[0].get('start_page', 0) or 0) > 1) else None
                cover_page_count = existing_cover_pages if existing_cover_pages is not None else (1 if total_items <= 10 else (2 if total_items <= 25 else 3))
                current_page = cover_page_count + 1

                new_manifest = []
                for itm in sorted_items:
                    pc = itm['page_count']
                    new_manifest.append({
                        'id': str(itm['id']),
                        'title': itm['title'],
                        'item_type': itm['item_type'],
                        'annexure': itm.get('annexure', ''),
                        'start_page': current_page,
                        'page_count': pc,
                        'end_page': current_page + pc - 1
                    })
                    current_page += pc

                # Phase 3: Single source of truth for the offset mapping
                from .services.pdf_merger import compute_filing_pack_page_mapping
                page_mapping = compute_filing_pack_page_mapping(old_manifest, new_manifest)
                import uuid
                page_mapping_id = str(uuid.uuid4()) if page_mapping else None

                from django.utils import timezone
                now = timezone.now()
                master_title = f"Master Case Filing Pack ({case_obj.case_title})"
                uploader = request.user or case_obj.assigned_advocate or case_obj.solo_advocate
                
                master_doc = old_master
                if not master_doc:
                    master_doc, _ = UserDocument.objects.get_or_create(
                        case_id=case_id,
                        document_title=master_title,
                        defaults={
                            'document_type': 'drafting',
                            'document_category': 'case_filing_pack',
                            'uploaded_by': uploader,
                            'verification_status': 'verified',
                            'is_in_all_documents': True,
                            'is_in_other_documents': False,
                            'is_deleted': False
                        }
                    )

                import json
                master_doc.verification_notes = json.dumps({
                    'manifest': new_manifest,
                    'manifest_json': new_manifest,
                    'last_page_mapping': page_mapping,
                    'last_page_mapping_id': page_mapping_id,
                    'is_recompiling': True,
                })
                master_doc.updated_at = now
                master_doc.save(update_fields=['verification_notes', 'updated_at'])

            order_saved = True
            if page_mapping or new_manifest:
                self._migrate_draft_versions_background(case_id, page_mapping, page_mapping_id, old_manifest=old_manifest, new_manifest=new_manifest)

            from .services.pdf_merger import trigger_auto_recompile_master_pack
            trigger_auto_recompile_master_pack(str(case_id), request.user)

            from .serializers import UserDocumentSerializer
            serializer = UserDocumentSerializer(master_doc, context={'request': request})
            doc_data = serializer.data
            doc_data['is_recompiling'] = True

            return Response({
                "detail": "Filing pack reordered successfully. PDF recompilation in progress.",
                "master_document": doc_data,
                "is_recompiling": True,
                "old_manifest": old_manifest,
                "new_manifest": new_manifest,
                "page_mapping": page_mapping,
                "page_mapping_id": page_mapping_id,
                "updated_at": master_doc.updated_at.isoformat() if master_doc.updated_at else None
            }, status=status.HTTP_200_OK)
        except Exception as e:
            print(f"Error recompiling merged PDF after reorder: {e}")
            import traceback
            traceback.print_exc()
            if not order_saved:
                return Response({'detail': 'Unable to save the filing index.'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
            return Response({
                "detail": f"Order saved, but PDF recompilation had an issue: {str(e)}"
            }, status=status.HTTP_200_OK)

    @action(detail=False, methods=['post'], url_path='set-bookmark-group')
    def set_bookmark_group(self, request):
        """
        Assigns one or multiple documents/forms to a specific date / sub-bookmark folder
        and automatically recompiles the Master Filing Pack PDF.
        """
        if request.user.user_type == 'client':
            return Response(
                {"detail": "Clients are not permitted to edit document bookmarks."},
                status=status.HTTP_403_FORBIDDEN
            )

        case_id = request.data.get('case_id')
        if not case_id:
            return Response({"detail": "case_id is required."}, status=status.HTTP_400_BAD_REQUEST)

        bookmark_group = str(request.data.get('bookmark_group') or '').strip()
        parent_id = str(request.data.get('parent_id') or '').strip()
        old_bookmark_group = str(request.data.get('old_bookmark_group') or '').strip()
        delete_bookmark_group = str(request.data.get('delete_bookmark_group') or '').strip()
        document_date = request.data.get('document_date') or None
        item_ids = request.data.get('item_ids') or []
        items = request.data.get('items') or []

        if not item_ids and items:
            item_ids = [it.get('id') for it in items if isinstance(it, dict) and it.get('id')]
        elif isinstance(item_ids, str):
            item_ids = [item_ids]

        # Normalise parent_id and bookmark_group
        if parent_id:
            if parent_id.lower() in ('none', 'root', '__none__', 'clear', 'direct', 'no sub-bookmark'):
                bookmark_group = 'NONE'
            elif parent_id.lower() in ('index', 'overview', 'table of contents'):
                bookmark_group = 'INDEX'
            elif not parent_id.startswith('parent:'):
                bookmark_group = f"parent:{parent_id}"
            else:
                bookmark_group = parent_id
        elif bookmark_group:
            if bookmark_group.lower() in ('none', 'root', '__none__', 'clear', 'direct', 'no sub-bookmark'):
                bookmark_group = 'NONE'
            elif bookmark_group.lower() in ('index', 'overview', 'table of contents'):
                bookmark_group = 'INDEX'

        from .models_templates import FilledCourtForm

        toggle_style = str(request.data.get('toggle_style') or '').strip().lower()
        style_obj = request.data.get('style')
        from .services.pdf_merger import parse_bookmark_group, encode_bookmark_group

        if toggle_style or (style_obj is not None):
            for iid in item_ids:
                doc = UserDocument.objects.filter(id=iid, case_id=case_id).first()
                if doc:
                    p_key, cur_b, cur_i, cur_u = parse_bookmark_group(doc.bookmark_group)
                    if toggle_style == 'bold': cur_b = not cur_b
                    elif toggle_style == 'italic': cur_i = not cur_i
                    elif toggle_style == 'underline': cur_u = not cur_u
                    if isinstance(style_obj, dict):
                        if 'bold' in style_obj: cur_b = bool(style_obj['bold'])
                        if 'italic' in style_obj: cur_i = bool(style_obj['italic'])
                        if 'underline' in style_obj: cur_u = bool(style_obj['underline'])
                    doc.bookmark_group = encode_bookmark_group(p_key, cur_b, cur_i, cur_u)
                    doc.save(update_fields=['bookmark_group'])

                form = FilledCourtForm.objects.filter(id=iid, case_id=case_id).first()
                if form:
                    p_key, cur_b, cur_i, cur_u = parse_bookmark_group(form.bookmark_group)
                    if toggle_style == 'bold': cur_b = not cur_b
                    elif toggle_style == 'italic': cur_i = not cur_i
                    elif toggle_style == 'underline': cur_u = not cur_u
                    if isinstance(style_obj, dict):
                        if 'bold' in style_obj: cur_b = bool(style_obj['bold'])
                        if 'italic' in style_obj: cur_i = bool(style_obj['italic'])
                        if 'underline' in style_obj: cur_u = bool(style_obj['underline'])
                    form.bookmark_group = encode_bookmark_group(p_key, cur_b, cur_i, cur_u)
                    form.save(update_fields=['bookmark_group'])
        elif delete_bookmark_group:
            import re
            from datetime import datetime
            clean_del = delete_bookmark_group.replace('📅', '').strip()
            variants = [
                delete_bookmark_group,
                clean_del,
                f"📅 {clean_del}",
                clean_del.replace('Date:', '').strip(),
                clean_del.replace('Date: ', '').strip(),
                f"📅 Date: {clean_del.replace('Date:', '').strip()}"
            ]

            # 1. Update any documents matching item_ids directly to 'NONE' (no sub-bookmark)
            if item_ids:
                UserDocument.objects.filter(case_id=case_id, id__in=item_ids).update(bookmark_group='NONE', parent_document=None)
                FilledCourtForm.objects.filter(case_id=case_id, id__in=item_ids).update(bookmark_group='NONE')

            # 2. Update any documents matching bookmark_group variants or child paths to 'NONE'
            UserDocument.objects.filter(case_id=case_id, bookmark_group__in=variants).update(bookmark_group='NONE', parent_document=None)
            FilledCourtForm.objects.filter(case_id=case_id, bookmark_group__in=variants).update(bookmark_group='NONE')
            UserDocument.objects.filter(case_id=case_id, bookmark_group__startswith=f"{clean_del} /").update(bookmark_group='NONE', parent_document=None)
            FilledCourtForm.objects.filter(case_id=case_id, bookmark_group__startswith=f"{clean_del} /").update(bookmark_group='NONE')

            # 3. If delete_bookmark_group contains a date (e.g. "Date: 03/11/2026") and is a top-level date folder (not a nested sub-folder),
            # update any documents with this document_date or upload date to 'NONE' so they don't auto-group back into it
            if '/' not in clean_del:
                date_match = re.search(r'(\d{1,2}[\/\.\-]\d{1,2}[\/\.\-]\d{2,4})', clean_del)
                if date_match:
                    raw_d = date_match.group(1).replace('.', '/').replace('-', '/')
                    try:
                        dt = datetime.strptime(raw_d, '%d/%m/%Y')
                        iso_d = dt.strftime('%Y-%m-%d')
                        UserDocument.objects.filter(case_id=case_id, document_date=iso_d).update(bookmark_group='NONE')
                        FilledCourtForm.objects.filter(case_id=case_id, document_date=iso_d).update(bookmark_group='NONE')
                        UserDocument.objects.filter(case_id=case_id, document_date__isnull=True, uploaded_at__date=dt.date()).update(bookmark_group='NONE')
                        FilledCourtForm.objects.filter(case_id=case_id, document_date__isnull=True, created_at__date=dt.date()).update(bookmark_group='NONE')
                    except Exception as date_parse_err:
                        print(f"Error parsing date from delete_bookmark_group: {date_parse_err}")
        elif old_bookmark_group:
            clean_old = old_bookmark_group.replace('📅', '').strip()
            UserDocument.objects.filter(case_id=case_id, bookmark_group__in=[old_bookmark_group, clean_old, f"📅 {clean_old}"]).update(bookmark_group=bookmark_group)
            FilledCourtForm.objects.filter(case_id=case_id, bookmark_group__in=[old_bookmark_group, clean_old, f"📅 {clean_old}"]).update(bookmark_group=bookmark_group)
            
            # Also update any sub-bookmarks whose prefix starts with clean_old + " /"
            old_prefix = f"{clean_old} /"
            new_prefix = f"{bookmark_group} /"
            for doc in UserDocument.objects.filter(case_id=case_id, bookmark_group__startswith=old_prefix):
                doc.bookmark_group = new_prefix + doc.bookmark_group[len(old_prefix):]
                doc.save(update_fields=['bookmark_group'])
            for form in FilledCourtForm.objects.filter(case_id=case_id, bookmark_group__startswith=old_prefix):
                form.bookmark_group = new_prefix + form.bookmark_group[len(old_prefix):]
                form.save(update_fields=['bookmark_group'])
        elif item_ids:
            target_parent_raw = bookmark_group or parent_id or 'NONE'
            for iid in item_ids:
                doc = UserDocument.objects.filter(id=iid, case_id=case_id).first()
                if doc:
                    _, cur_b, cur_i, cur_u = parse_bookmark_group(doc.bookmark_group)
                    new_bg = encode_bookmark_group(target_parent_raw, cur_b, cur_i, cur_u)
                    doc.bookmark_group = new_bg
                    if target_parent_raw.upper() in ('NONE', 'INDEX'):
                        doc.parent_document = None
                    else:
                        clean_pid = target_parent_raw[7:] if target_parent_raw.startswith('parent:') else target_parent_raw
                        p_doc = UserDocument.objects.filter(id=clean_pid, case_id=case_id).first()
                        doc.parent_document = p_doc
                    if document_date:
                        doc.document_date = document_date
                    doc.save()

                form = FilledCourtForm.objects.filter(id=iid, case_id=case_id).first()
                if form:
                    _, cur_b, cur_i, cur_u = parse_bookmark_group(form.bookmark_group)
                    new_bg = encode_bookmark_group(target_parent_raw, cur_b, cur_i, cur_u)
                    form.bookmark_group = new_bg
                    if document_date:
                        form.document_date = document_date
                    form.save()

        # Recompile Master PDF
        from .services.pdf_merger import generate_merged_case_filing_pdf
        master_doc = generate_merged_case_filing_pdf(str(case_id), user=request.user)

        return Response({
            "success": True,
            "bookmark_group": bookmark_group,
            "updated_count": len(item_ids),
            "master_document": UserDocumentSerializer(master_doc, context={'request': request}).data if master_doc else None,
            "master_doc_id": str(master_doc.id) if master_doc else None,
            "master_doc_url": master_doc.document_file.url if master_doc and master_doc.document_file else None
        }, status=status.HTTP_200_OK)

    @action(detail=False, methods=['get'], url_path='filing-pack-manifest', permission_classes=[permissions.AllowAny])
    def filing_pack_manifest(self, request):
        """
        Returns structured page ranges for every sub-document in the Master Case Filing Pack.
        Used by DocuMind / LiquidText to remap excerpts, ink notes, and highlights when files are rearranged.
        """
        case_id = request.query_params.get('case_id')
        if not case_id:
            return Response({"detail": "case_id parameter is required."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            import uuid
            uuid.UUID(str(case_id))
        except (ValueError, TypeError):
            return Response({"manifest": []}, status=status.HTTP_200_OK)

        master_doc = UserDocument.objects.filter(
            case_id=case_id,
            is_deleted=False,
            is_in_all_documents=True,
            document_title__icontains="Master Case Filing Pack"
        ).order_by('-updated_at').first()

        if not master_doc:
            return Response({"manifest": []}, status=status.HTTP_200_OK)

        import json
        manifest = []
        page_mapping = {}
        page_mapping_id = None
        all_files_replaced = False
        if master_doc.verification_notes:
            try:
                parsed = json.loads(master_doc.verification_notes)
                if isinstance(parsed, list):
                    manifest = parsed
                elif isinstance(parsed, dict):
                    manifest = parsed.get('manifest_json', parsed.get('manifest', []))
                    page_mapping = parsed.get('last_page_mapping', {})
                    page_mapping_id = parsed.get('last_page_mapping_id')
                    all_files_replaced = bool(parsed.get('all_files_replaced', False))
                    if not all_files_replaced and page_mapping:
                        non_cover_mappings = [v for k, v in page_mapping.items() if str(k) != '1']
                        if non_cover_mappings and all(v is None or v == -1 for v in non_cover_mappings):
                            all_files_replaced = True
            except Exception:
                manifest = []

        master_url = None
        if master_doc.document_file:
            try:
                master_url = request.build_absolute_uri(master_doc.document_file.url)
            except Exception:
                master_url = master_doc.document_file.url

        return Response({
            "case_id": case_id,
            "master_document_id": str(master_doc.id),
            "master_url": master_url,
            "manifest": manifest,
            "page_mapping": page_mapping,
            "page_mapping_id": page_mapping_id,
            "all_files_replaced": all_files_replaced,
            "updated_at": master_doc.updated_at.isoformat() if master_doc.updated_at else None
        }, status=status.HTTP_200_OK)
