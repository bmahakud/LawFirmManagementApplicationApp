from rest_framework import serializers
from .models import Case, CaseActivity, Hearing, CaseDraft
from documents.models import UserDocument
from core.serializers import ClientField
from .serializers_service import ServiceAttemptListSerializer
from rest_framework.exceptions import APIException
from .court_import.identity import CaseIdentityConflict


class CaseCNRConflict(APIException):
    status_code = 409
    default_detail = {'code': 'duplicate_cnr', 'detail': 'A case with this CNR already exists in the current scope.'}
    default_code = 'duplicate_cnr'

class CaseActivitySerializer(serializers.ModelSerializer):
    performed_by_name = serializers.CharField(source='performed_by.get_full_name', read_only=True)
    
    class Meta:
        model = CaseActivity
        fields = '__all__'

class HearingSerializer(serializers.ModelSerializer):
    class Meta:
        model = Hearing
        fields = '__all__'

class CaseDraftSerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(source='created_by.get_full_name', read_only=True)
    
    class Meta:
        model = CaseDraft
        fields = '__all__'

class CaseSerializer(serializers.ModelSerializer):
    def get_fields(self):
        fields = super().get_fields()
        if self.instance is not None and getattr(self.instance, 'court_imported', False):
            fields['case_type'].allow_blank = True
        return fields

    court_import_details = serializers.SerializerMethodField()
    access = serializers.SerializerMethodField()

    def get_access(self, obj):
        from .access import case_access
        request = self.context.get('request')
        return case_access(request.user, obj) if request and request.user.is_authenticated else None

    def get_court_import_details(self, obj):
        if not obj.court_imported:
            return None
        source = getattr(obj, 'court_import_provenance', None)
        if source is None:
            return None
        return {'source_mode': source.source_mode, 'captured_at': source.captured_at,
                'imported_at': source.imported_at, 'original_court_fields': source.original_court_fields,
                'latest_court_fields': source.latest_court_fields, 'refreshed_at': source.refreshed_at,
                'refresh_metadata': source.refresh_metadata}

    def create(self, validated_data):
        try:
            return super().create(validated_data)
        except CaseIdentityConflict:
            raise CaseCNRConflict() from None

    def update(self, instance, validated_data):
        try:
            return super().update(instance, validated_data)
        except CaseIdentityConflict:
            raise CaseCNRConflict() from None
    client = ClientField()
    client_name = serializers.CharField(source='client.get_full_name', read_only=True)
    advocate_name = serializers.CharField(source='assigned_advocate.get_full_name', read_only=True)
    assigned_advocate_name = serializers.CharField(source='assigned_advocate.get_full_name', read_only=True)
    paralegal_name = serializers.CharField(source='assigned_paralegal.get_full_name', read_only=True)
    branch_name = serializers.CharField(source='branch.branch_name', read_only=True)
    solo_advocate_name = serializers.CharField(source='solo_advocate.get_full_name', read_only=True)
    
    is_lead_converted = serializers.SerializerMethodField()
    originating_lead_id = serializers.SerializerMethodField()

    def get_is_lead_converted(self, obj):
        try:
            return bool(getattr(obj, 'originating_lead', None))
        except Exception:
            return False

    def get_originating_lead_id(self, obj):
        try:
            lead = getattr(obj, 'originating_lead', None)
            return str(lead.id) if lead else None
        except Exception:
            return None

    activities = CaseActivitySerializer(many=True, read_only=True)
    hearings = HearingSerializer(many=True, read_only=True)
    drafts = CaseDraftSerializer(many=True, read_only=True)
    service_attempts = ServiceAttemptListSerializer(many=True, read_only=True)
    description = serializers.CharField(required=False, allow_blank=True, allow_null=True, default='')

    def validate(self, attrs):
        if 'description' in attrs and attrs['description'] is None:
            attrs['description'] = ''
        return super().validate(attrs)
    
    class Meta:
        model = Case
        fields = [
            'id', 'created_by', 'creator_role', 'access', 'firm', 'branch', 'branch_name', 'solo_advocate', 'solo_advocate_name',
            'client', 'client_name', 'assigned_advocate', 'advocate_name', 'assigned_advocate_name',
            'assigned_paralegal', 'paralegal_name', 'case_title', 'case_number', 'is_registered', 'registration_number',
            'filing_stage', 'advocate_ref_no', 'unregistered_no', 'registered_case_no', 'case_no', 'case_year',
            'case_type', 'description', 'status', 'category', 'priority', 'stage',
            'case_summary', 'billing_type', 'estimated_value', 'total_fee', 'hearing_fee', 'additional_expenses',
            'payment_terms', 'loe_notes',
            'petitioner_name', 'respondent_name', 'opposing_counsel', 'court_name', 'court_no',
            'judge_name', 'district', 'state', 'representing', 'cnr_number',
            'filing_date', 'next_hearing_date', 'created_at', 'updated_at',
            'court_imported', 'court_filing_number', 'court_registration_date',
            'court_previous_hearing_date', 'court_next_hearing_date', 'court_import_details',
            'is_lead_converted', 'originating_lead_id',
            'activities', 'hearings', 'drafts', 'service_attempts'
        ]
        read_only_fields = ['id', 'firm', 'solo_advocate', 'created_at', 'updated_at', 'is_lead_converted', 'originating_lead_id',
                            'court_imported', 'court_filing_number', 'court_registration_date',
                            'court_previous_hearing_date', 'court_next_hearing_date', 'court_import_details']
