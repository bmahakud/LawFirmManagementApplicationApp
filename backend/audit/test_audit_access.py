from django.urls import reverse
from rest_framework.test import APITestCase

from accounts.models import CustomUser
from firms.models import Firm
from audit.models import AuditLog


class AuditAccessTests(APITestCase):
    def setUp(self):
        self.firm = Firm.objects.create(firm_name='Firm One', firm_code='ONE')
        other_firm = Firm.objects.create(firm_name='Firm Two', firm_code='TWO')
        self.owner = CustomUser.objects.create_user(username='owner', user_type='super_admin', firm=self.firm, phone_number='9000000000')
        self.log = AuditLog.objects.create(user=self.owner, firm=self.firm, action='create_user', description='Own firm event')
        self.other_log = AuditLog.objects.create(firm=other_firm, action='create_user', description='Other firm event')

    def test_only_firm_owner_can_read_firm_logs(self):
        for index, role in enumerate(['admin', 'advocate', 'paralegal', 'client', 'partner_manager']):
            user = CustomUser.objects.create_user(username=role, user_type=role, firm=self.firm, phone_number=f'900000001{index}')
            self.client.force_authenticate(user)
            for url in [reverse('auditlog-list'), reverse('auditlog-detail', args=[self.log.pk]), reverse('firm-activity'), reverse('firm-activity-people')]:
                response = self.client.get(url)
                self.assertEqual(response.status_code, 403, (role, url, response.data))

    def test_owner_can_only_read_own_firm_logs(self):
        self.client.force_authenticate(self.owner)
        response = self.client.get(reverse('auditlog-list'))
        self.assertEqual(response.status_code, 200)
        ids = [entry['id'] for entry in response.data['results']]
        self.assertIn(str(self.log.pk), ids)
        self.assertNotIn(str(self.other_log.pk), ids)
        self.assertEqual(self.client.get(reverse('auditlog-detail', args=[self.other_log.pk])).status_code, 403)

    def test_admin_dashboard_does_not_expose_firm_audit_records(self):
        user = CustomUser.objects.create_user(username='admin', user_type='admin', firm=self.firm, phone_number='9000000098')
        self.client.force_authenticate(user)
        response = self.client.get('/api/dashboard/')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['recent_activity'], [])

    def test_platform_owner_retains_global_audit_access(self):
        user = CustomUser.objects.create_user(username='platform', user_type='platform_owner', phone_number='9000000099')
        self.client.force_authenticate(user)
        self.assertEqual(self.client.get(reverse('auditlog-detail', args=[self.other_log.pk])).status_code, 200)
