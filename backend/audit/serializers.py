from rest_framework import serializers
from .middleware import ACCOUNT_ACTIONS, AREAS, TRACKED_ROLES
from .models import AuditLog


class AuditLogSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()

    def get_user_name(self, entry):
        return entry.actor_name or (entry.user.get_full_name() if entry.user_id else '')
    
    class Meta:
        model = AuditLog
        fields = [
            'id', 'user', 'user_name', 'action', 'description',
            'ip_address', 'user_agent', 'created_at'
        ]
        read_only_fields = ['id', 'created_at']


class FirmActivityFilterSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=TRACKED_ROLES, required=False)
    person = serializers.UUIDField(required=False)
    area = serializers.ChoiceField(choices=AREAS, required=False)
    q = serializers.CharField(max_length=160, required=False, allow_blank=True)
    since = serializers.DateTimeField(required=False)
    until = serializers.DateTimeField(required=False)

    def validate(self, attrs):
        if 'since' in attrs and 'until' in attrs and attrs['since'] >= attrs['until']:
            raise serializers.ValidationError({'until': 'End date must follow the start date.'})
        return attrs


class FirmActivitySerializer(serializers.ModelSerializer):
    activity = serializers.SerializerMethodField()
    area = serializers.SerializerMethodField()

    def get_activity(self, entry):
        return ACCOUNT_ACTIONS.get(entry.action, entry.description)

    def get_area(self, entry):
        if entry.action in ACCOUNT_ACTIONS:
            return AREAS['account']
        return AREAS[entry.resource_type]

    class Meta:
        model = AuditLog
        fields = ['id', 'actor_name', 'actor_role', 'activity', 'area', 'resource_id', 'created_at']
