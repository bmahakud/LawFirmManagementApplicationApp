from datetime import timedelta

from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from accounts.models import CustomUser, UserFirmRole
from clients.models import Client
from firms.models import Firm
from .models import AuditLog


class FirmActivityTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.firm = Firm.objects.create(firm_name='Example Firm', firm_code='EXAMPLE')
        cls.other_firm = Firm.objects.create(firm_name='Other Firm', firm_code='OTHER')

        def user(name, role, number, firm=cls.firm):
            return CustomUser.objects.create_user(
                username=name.lower(), first_name=name, user_type=role,
                phone_number=f'+91000000000{number}', firm=firm,
            )

        cls.owner = user('Owner', 'super_admin', 1)
        cls.advocate = user('Advocate', 'advocate', 2)
        cls.paralegal = user('Paralegal', 'paralegal', 3)
        cls.client_user = user('Client', 'client', 4)
        cls.other_owner = user('Other', 'super_admin', 5, cls.other_firm)
        cls.branch_admin = user('Admin', 'admin', 6)
        cls.unassigned_owner = user('Unassigned', 'super_admin', 7, None)
        cls.other_advocate = user('Outside', 'advocate', 8, cls.other_firm)

    def authenticated(self, user):
        token, _ = Token.objects.get_or_create(user=user)
        return APIClient(HTTP_AUTHORIZATION=f'Token {token.key}')

    def test_successful_mutation_and_record_view_are_audited_without_payload(self):
        advocate = self.authenticated(self.advocate)
        events = reverse('calendarevent-list')
        start = timezone.now()
        event = {
            'event_type': 'meeting',
            'start_datetime': start.isoformat(),
            'end_datetime': (start + timedelta(hours=1)).isoformat(),
        }
        response = advocate.post(events, {
            **event, 'title': 'Private meeting title', 'description': 'Private meeting notes',
        }, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        event_id = str(response.data['id'])
        detail = reverse('calendarevent-detail', args=[event_id])
        self.assertEqual(advocate.get(detail).status_code, 200)
        self.assertEqual(advocate.patch(detail, {'description': 'New private notes'}, format='json').status_code, 200)
        self.assertEqual(advocate.get('/api/users/me/').status_code, 200)
        self.assertEqual(self.authenticated(self.client_user).post(events, {
            **event, 'title': 'Unavailable action',
        }, format='json').status_code, 403)

        log = self.authenticated(self.owner).get(reverse('firm-activity'))
        self.assertEqual(log.status_code, 200)
        rows = log.data['results']
        self.assertEqual(
            [row['activity'] for row in rows],
            ['Updated calendar event', 'Viewed calendar event', 'Created calendar event'],
        )
        self.assertTrue(all(row['actor_role'] == 'advocate' and row['resource_id'] == event_id for row in rows))
        self.assertNotIn('Private', str(log.data))
        self.assertNotIn('user_agent', rows[0])

    def test_firm_scope_and_actor_identity_survive_a_firm_switch_or_deletion(self):
        AuditLog.objects.create(user=self.advocate, action='login')
        AuditLog.objects.create(user=self.paralegal, action='login')
        AuditLog.objects.create(user=self.client_user, action='otp_verified')
        AuditLog.objects.create(user=self.other_advocate, action='login')
        self.assertEqual(self.authenticated(self.paralegal).get(reverse('firm-activity')).status_code, 403)
        self.advocate.firm = self.other_firm
        self.advocate.user_type = 'client'
        self.advocate.first_name = 'Renamed'
        self.advocate.save()
        self.paralegal.delete()

        url = reverse('firm-activity')
        owner = self.authenticated(self.owner)
        self.assertEqual(owner.get(url).data['count'], 3)
        other_log = self.authenticated(self.other_owner).get(url).data
        self.assertEqual(other_log['count'], 1)
        self.assertEqual(other_log['results'][0]['actor_name'], 'Outside')
        for user in (self.advocate, self.client_user, self.branch_admin, self.unassigned_owner):
            self.assertEqual(self.authenticated(user).get(url).status_code, 403)
        self.assertEqual(APIClient().get(url).status_code, 401)
        advocate_entry = owner.get(url, {'role': 'advocate', 'q': 'signed in', 'area': 'account'}).data['results'][0]
        self.assertEqual(advocate_entry['actor_name'], 'Advocate')
        self.assertEqual(advocate_entry['actor_role'], 'advocate')
        deleted_entry = owner.get(url, {'role': 'paralegal'}).data['results'][0]
        self.assertEqual(deleted_entry['actor_name'], 'Paralegal')
        self.assertEqual(owner.get(url, {'role': 'client'}).data['count'], 1)
        self.assertEqual(owner.get(url, {'role': 'unknown'}).status_code, 400)
        self.assertEqual(owner.get(url, {'until': 'invalid'}).status_code, 400)

    def test_date_filters_and_pagination(self):
        for _ in range(21):
            AuditLog.objects.create(user=self.advocate, action='logout')
        api = self.authenticated(self.owner)
        url = reverse('firm-activity')
        first = api.get(url).data
        self.assertEqual(first['count'], 21)
        self.assertEqual(first['total_pages'], 2)
        self.assertEqual(len(first['results']), 20)
        self.assertTrue(first['next'])
        self.assertEqual(len(api.get(url, {'page': 2}).data['results']), 1)
        small = api.get(url, {'page_size': 10}).data
        self.assertEqual(small['total_pages'], 3)
        self.assertEqual(len(small['results']), 10)
        large = api.get(url, {'page_size': 50}).data
        self.assertEqual(large['total_pages'], 1)
        self.assertEqual(len(large['results']), 21)
        empty = api.get(url, {'since': timezone.now().isoformat()}).data
        self.assertEqual(empty['count'], 0)
        self.assertEqual(empty['total_pages'], 1)

    def test_people_are_scoped_to_the_firm_and_keep_their_firm_role(self):
        self.paralegal.firm = self.other_firm
        self.paralegal.user_type = 'advocate'
        self.paralegal.save()
        UserFirmRole.objects.update_or_create(
            user=self.paralegal, firm=self.firm, defaults={'user_type': 'paralegal'},
        )

        self.client_user.firm = self.other_firm
        self.client_user.save()
        UserFirmRole.objects.filter(user=self.client_user, firm=self.firm).delete()
        Client.objects.get_or_create(
            firm=self.firm, user_account=self.client_user, defaults={'first_name': 'Client'},
        )

        url = reverse('firm-activity-people')
        response = self.authenticated(self.owner).get(url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            {person['id']: person['role'] for person in response.data},
            {
                str(self.advocate.id): 'advocate',
                str(self.paralegal.id): 'paralegal',
                str(self.client_user.id): 'client',
                str(self.branch_admin.id): 'admin',
            },
        )
        self.assertEqual(self.authenticated(self.branch_admin).get(url).status_code, 403)

    def test_admin_activity_is_recorded_filterable_and_scoped_to_its_firm(self):
        start = timezone.now()
        response = self.authenticated(self.branch_admin).post(reverse('calendarevent-list'), {
            'event_type': 'meeting', 'title': 'Private admin meeting',
            'start_datetime': start.isoformat(),
            'end_datetime': (start + timedelta(hours=1)).isoformat(),
        }, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        AuditLog.objects.create(user=self.branch_admin, action='login')
        external_admin = CustomUser.objects.create_user(username='external-admin', user_type='admin',
            firm=self.other_firm, phone_number='+919999999999')
        AuditLog.objects.create(user=external_admin, action='login')

        api = self.authenticated(self.owner)
        response = api.get(reverse('firm-activity'), {'role': 'admin', 'person': str(self.branch_admin.pk)})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['count'], 2)
        self.assertEqual({row['activity'] for row in response.data['results']}, {'Signed in', 'Created calendar event'})
        self.assertTrue(all(row['actor_role'] == 'admin' for row in response.data['results']))
        self.assertNotIn('Private admin meeting', str(response.data))
        self.assertEqual(api.get(reverse('firm-activity'), {'role': 'admin', 'person': str(external_admin.pk)}).data['count'], 0)
        people = api.get(reverse('firm-activity-people')).data
        self.assertIn({'id': str(self.branch_admin.pk), 'name': 'Admin', 'role': 'admin'}, people)
        self.assertNotIn(str(external_admin.pk), {person['id'] for person in people})
        self.assertEqual(self.authenticated(self.branch_admin).get(reverse('firm-activity')).status_code, 403)

    def test_person_filter_uses_account_id_and_preserves_the_firm_boundary(self):
        self.paralegal.first_name = self.advocate.first_name
        self.paralegal.user_type = 'advocate'
        self.paralegal.save()
        selected = AuditLog.objects.create(user=self.advocate, action='login')
        AuditLog.objects.create(user=self.paralegal, action='login')
        AuditLog.objects.create(user=self.other_advocate, action='logout')

        api = self.authenticated(self.owner)
        people = api.get(reverse('firm-activity-people')).data
        names = {person['name'] for person in people if person['role'] == 'advocate'}
        self.assertEqual(names, {'Advocate (advocate)', 'Advocate (paralegal)'})
        url = reverse('firm-activity')
        response = api.get(url, {'person': str(self.advocate.id)})
        self.assertEqual([entry['id'] for entry in response.data['results']], [str(selected.id)])
        self.assertEqual(api.get(url, {'person': str(self.other_advocate.id)}).data['count'], 0)
        self.assertEqual(api.get(url, {'person': str(self.advocate.id), 'role': 'client'}).data['count'], 0)
        self.assertEqual(api.get(url, {'person': 'invalid'}).status_code, 400)
