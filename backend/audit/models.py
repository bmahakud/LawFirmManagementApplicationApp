from django.db import models
import uuid


class AuditLog(models.Model):
    """Track user actions for compliance"""
    
    ACTION_CHOICES = [
        ('login', 'Login'),
        ('logout', 'Logout'),
        ('create_user', 'Create User'),
        ('update_user', 'Update User'),
        ('delete_user', 'Delete User'),
        ('verify_document', 'Verify Document'),
        ('change_password', 'Change Password'),
        ('otp_sent', 'OTP Sent'),
        ('otp_verified', 'OTP Verified'),
    ]
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        'accounts.CustomUser', on_delete=models.SET_NULL, null=True, related_name='audit_logs',
    )
    actor_name = models.CharField(max_length=320, blank=True)
    actor_role = models.CharField(max_length=20, blank=True)
    action = models.CharField(max_length=50, choices=ACTION_CHOICES)
    description = models.TextField(blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.TextField(blank=True)
    
    # Context
    resource_type = models.CharField(max_length=50, blank=True, null=True)
    resource_id = models.CharField(max_length=255, blank=True, null=True)
    firm = models.ForeignKey('firms.Firm', on_delete=models.SET_NULL, null=True, blank=True, related_name='audit_logs')
    
    created_at = models.DateTimeField(auto_now_add=True)
    
    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['user', '-created_at']),
            models.Index(fields=['action', '-created_at']),
            models.Index(fields=['firm', '-created_at', '-id'], name='audit_firm_recent_idx'),
        ]

    def save(self, *args, **kwargs):
        if self._state.adding and self.user_id:
            self.firm_id = self.firm_id or self.user.firm_id
            self.actor_name = self.actor_name or self.user.get_full_name() or self.user.username
            self.actor_role = self.actor_role or self.user.user_type
        super().save(*args, **kwargs)
    
    def __str__(self):
        return f"{self.actor_name or self.user or 'Deleted user'} - {self.get_action_display()}"
