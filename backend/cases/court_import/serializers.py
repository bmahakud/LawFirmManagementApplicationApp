from rest_framework import serializers

from .parser import normalize_cnr, _case_type, _serial, _year


class StrictSerializer(serializers.Serializer):
    def to_internal_value(self, data):
        if not isinstance(data, dict):
            raise serializers.ValidationError({'non_field_errors': ['A JSON object is required.']})
        if set(data) - set(self.fields):
            raise serializers.ValidationError({'non_field_errors': ['Unsupported input fields.']})
        return super().to_internal_value(data)


class StringField(serializers.CharField):
    def to_internal_value(self, data):
        if not isinstance(data, str):
            raise serializers.ValidationError('A string is required.')
        try:
            data.encode('utf-8')
        except UnicodeEncodeError:
            raise serializers.ValidationError('Valid Unicode text is required.')
        if any(ord(char) < 32 and char not in '\t\n\r\f\v' for char in data):
            raise serializers.ValidationError('Unsupported control characters.')
        return super().to_internal_value(data)


class SearchSerializer(StrictSerializer):
    refresh_case_id = serializers.UUIDField(required=False)
    method = serializers.ChoiceField(choices=['cnr', 'case_number'])
    source_mode = serializers.ChoiceField(choices=['provider', 'pasted_plain_text'], default='provider')
    cnr_number = StringField(required=False, max_length=100)
    high_court = StringField(required=False, max_length=255)
    bench = StringField(required=False, max_length=255)
    case_type = StringField(required=False, max_length=50)
    case_number = StringField(required=False, max_length=50)
    year = StringField(required=False, max_length=4)

    def validate(self, data):
        method = data['method']
        needed = ['cnr_number'] if method == 'cnr' else ['high_court', 'bench', 'case_type', 'case_number', 'year']
        if any(not data.get(key) for key in needed):
            raise serializers.ValidationError('All fields for the selected search method are required.')
        if set(data) - {'method', 'source_mode', 'refresh_case_id', *needed}:
            raise serializers.ValidationError('Do not mix search methods.')
        try:
            if method == 'cnr':
                data['cnr_number'] = normalize_cnr(data['cnr_number'])
            else:
                data['case_type'] = _case_type(data['case_type'])
                data['case_number'] = _serial(data['case_number'])
                data['year'] = _year(data['year'])
        except ValueError as exc:
            raise serializers.ValidationError(str(exc))
        return data


class CaptureSerializer(StrictSerializer):
    text = StringField(required=False, max_length=100000, trim_whitespace=False)
    candidate_id = StringField(required=False, max_length=200)
    # This is an attestation by the user, not a claim of independent verification.
    permitted_use_confirmed = serializers.BooleanField()

    def validate_permitted_use_confirmed(self, value):
        if not value:
            raise serializers.ValidationError('Confirm permission to use this court record.')
        return value

    def validate(self, data):
        if ('text' in data) == ('candidate_id' in data):
            raise serializers.ValidationError('Supply either pasted text or one provider candidate ID.')
        return data


class ProviderCaptureSerializer(StrictSerializer):
    text = StringField(max_length=100000, trim_whitespace=False, required=False)
    preview = serializers.DictField(required=False)

    def validate(self, data):
        if ('text' in data) == ('preview' in data):
            raise serializers.ValidationError('A provider must return exactly one record format.')
        return data


class EmptySerializer(StrictSerializer):
    pass


class ConfirmSerializer(StrictSerializer):
    preview_version = serializers.UUIDField()
    reviewed = serializers.BooleanField()
    client_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    representing = serializers.ChoiceField(choices=['petitioner', 'respondent'], required=False, allow_null=True, default=None)
    assigned_advocate_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    assigned_paralegal_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    branch_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    internal_reference = StringField(required=False, allow_blank=True, max_length=100, default='')

    def validate_reviewed(self, value):
        if not value:
            raise serializers.ValidationError('Review the accepted case preview before importing.')
        return value


class RefreshSerializer(StrictSerializer):
    preview_version = serializers.UUIDField()
    reviewed = serializers.BooleanField()

    def validate_reviewed(self, value):
        if not value:
            raise serializers.ValidationError('Review the court changes before applying them.')
        return value


class CandidateSerializer(serializers.Serializer):
    """Allowlist the future provider response; never forward arbitrary upstream data."""
    id = StringField(max_length=200)
    label = StringField(max_length=500)
    cnr_number = StringField(max_length=16, required=False, allow_null=True)

    def validate_cnr_number(self, value):
        if value is None:
            return value
        try:
            return normalize_cnr(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc))


class ProviderResultSerializer(serializers.Serializer):
    mode = serializers.ChoiceField(choices=['manual_capture_required', 'candidates'])
    candidates = CandidateSerializer(many=True, max_length=50)
