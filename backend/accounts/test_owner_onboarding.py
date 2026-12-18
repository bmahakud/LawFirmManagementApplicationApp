from unittest.mock import patch
from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate
from accounts.models import CustomUser, UserFirmRole
from accounts.views import CustomUserViewSet
from firms.models import Firm


class OwnerOnboardingTests(TestCase):
    def setUp(self):
        self.platform_owner = CustomUser.objects.create_user(username='platform', email='platform@example.test', user_type='platform_owner', phone_number='9000000099')
        self.payload = {'user_type': 'super_admin', 'first_name': 'New', 'last_name': 'Owner',
                        'email': 'new@example.test', 'phone_number': '9000000001', 'password': 'TestPassword123!'}

    def submit(self, payload):
        request = APIRequestFactory().post('/api/users/add_user/', payload, format='json')
        force_authenticate(request, user=self.platform_owner)
        with patch('accounts.views.send_notification_email', return_value=True):
            return CustomUserViewSet.as_view({'post': 'add_user'})(request)

    def test_attach_to_unowned_firm(self):
        firm = Firm.objects.create(firm_name='Existing', email='firm@example.test', phone_number='9000000002')
        response = self.submit({**self.payload, 'firm': str(firm.pk)})
        self.assertEqual(response.status_code, 201, response.data)
        owner = CustomUser.objects.get(email=self.payload['email'])
        self.assertEqual(owner.firm_id, firm.pk)
        self.assertTrue(UserFirmRole.objects.filter(user=owner, firm=firm, user_type='super_admin').exists())

    def test_identity_and_address_fields_survive_onboarding(self):
        firm = Firm.objects.create(firm_name='Profile Firm', email='firm@example.test', phone_number='9000000002')
        details = {'date_of_birth': '1990-06-15', 'gender': 'M', 'address_line_1': 'Office 2',
                   'address_line_2': 'Court Road', 'city': 'Puri', 'state': 'Odisha', 'country': 'India',
                   'postal_code': '752001', 'pan_number': 'ABCDE1234F', 'bar_council_registration': 'OD/123/2020'}
        response = self.submit({**self.payload, **details, 'firm': str(firm.pk)})
        self.assertEqual(response.status_code, 201, response.data)
        for key, value in details.items():
            self.assertEqual(str(getattr(CustomUser.objects.get(email=self.payload['email']), key)), value)

    def test_reject_firm_with_owner(self):
        firm = Firm.objects.create(firm_name='Owned', email='firm@example.test', phone_number='9000000002')
        CustomUser.objects.create_user(username='existing', user_type='super_admin', firm=firm, phone_number='9000000098')
        response = self.submit({**self.payload, 'firm': str(firm.pk)})
        self.assertEqual(response.status_code, 400)
        self.assertFalse(CustomUser.objects.filter(email=self.payload['email']).exists())

    def test_team_roles_preserve_profile_details_and_branch(self):
        from firms.models import Branch
        firm = Firm.objects.create(firm_name='Team Firm', email='team@example.test', phone_number='9000000002')
        branch = Branch.objects.create(firm=firm, branch_name='Main')
        self.platform_owner.user_type = 'super_admin'
        self.platform_owner.firm = firm
        self.platform_owner.save()
        for index, role in enumerate(['admin', 'advocate', 'client', 'paralegal']):
            payload = {**self.payload, 'user_type': role, 'email': f'{role}@example.test',
                       'phone_number': f'900000010{index}', 'city': 'Puri', 'address_line_1': 'Court Road',
                       'date_of_birth': '1990-01-01', 'branch_id': str(branch.pk)}
            with patch('subscriptions.utils.can_add_user', return_value=(True, '', False)):
                response = self.submit(payload)
            self.assertEqual(response.status_code, 201, response.data)
            member = CustomUser.objects.get(email=payload['email'])
            self.assertEqual(member.city, 'Puri')
            self.assertEqual(str(member.date_of_birth), '1990-01-01')
            self.assertTrue(UserFirmRole.objects.filter(user=member, firm=firm, branch=branch).exists())

    def test_create_firm_and_attach_owner(self):
        response = self.submit({**self.payload, 'new_firm': {'firm_name': 'Brand New', 'city': 'Puri', 'state': 'Odisha', 'country': 'India', 'email': 'firm@example.test', 'phone_number': '9000000002'}})
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(CustomUser.objects.get(email=self.payload['email']).firm.firm_name, 'Brand New')

    def test_advocate_onboarding_accepts_gender_codes_and_legacy_labels(self):
        firm = Firm.objects.create(firm_name='Advocate Firm', firm_code='ADV')
        self.platform_owner.user_type = 'super_admin'
        self.platform_owner.firm = firm
        self.platform_owner.save()
        with patch('subscriptions.utils.can_add_user', return_value=(True, '', False)):
            for index, (submitted, expected) in enumerate([
                ('female', 'F'), ('M', 'M'), ('Other', 'O'), (None, ''), ('invalid', None),
            ]):
                with self.subTest(gender=submitted):
                    email = f'advocate{index}@example.test'
                    response = self.submit({**self.payload, 'user_type': 'advocate', 'email': email,
                                            'phone_number': f'900000020{index}', 'gender': submitted})
                    if expected is None:
                        self.assertEqual(response.status_code, 400, response.data)
                        self.assertIn('valid gender', response.data['error'])
                        self.assertFalse(CustomUser.objects.filter(email=email).exists())
                    else:
                        self.assertEqual(response.status_code, 201, response.data)
                        self.assertEqual(CustomUser.objects.get(email=email).gender, expected)

    def test_failed_owner_creation_rolls_back_firm(self):
        CustomUser.objects.create_user(username=self.payload['email'], email=self.payload['email'], user_type='client', phone_number='9000000098')
        before = Firm.objects.count()
        response = self.submit({**self.payload, 'new_firm': {'firm_name': 'Rollback Firm', 'city': 'Puri', 'state': 'Odisha', 'country': 'India', 'email': 'firm@example.test', 'phone_number': '9000000002'}})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(Firm.objects.count(), before)
