from django.urls import reverse
from rest_framework.test import APITestCase

from accounts.models import CustomUser
from firms.models import Firm


class InvalidUserIdTests(APITestCase):
    def setUp(self):
        firm = Firm.objects.create(firm_name='Route Test Firm', firm_code='ROUTES')
        self.admin = CustomUser.objects.create_user(username='admin', user_type='admin',
            firm=firm, phone_number='9000000000')
        self.client.force_authenticate(self.admin)

    def test_invalid_user_ids_return_404_instead_of_server_error(self):
        for identifier in ['new', 'not-a-uuid', '00000000-0000-0000-0000-000000000000']:
            url = reverse('user-detail', args=[identifier])
            self.assertEqual(self.client.get(url).status_code, 404)
            self.assertEqual(self.client.patch(url, {'first_name': 'Changed'}, format='json').status_code, 404)
        self.admin.refresh_from_db()
        self.assertEqual(self.admin.first_name, '')

    def test_real_user_detail_still_loads(self):
        response = self.client.get(reverse('user-detail', args=[self.admin.pk]))
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['id'], str(self.admin.pk))
