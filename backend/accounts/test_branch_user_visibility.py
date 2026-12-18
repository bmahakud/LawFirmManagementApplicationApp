from unittest.mock import patch
from django.urls import reverse
from rest_framework.test import APITestCase
from accounts.models import CustomUser, UserFirmRole
from firms.models import Firm, Branch


class BranchUserVisibilityTests(APITestCase):
    def setUp(self):
        self.firm = Firm.objects.create(firm_name='Main', firm_code='MAIN')
        self.other = Firm.objects.create(firm_name='Other', firm_code='OTHER')
        self.a = Branch.objects.create(firm=self.firm, branch_name='Branch A')
        self.b = Branch.objects.create(firm=self.firm, branch_name='Branch B')
        self.counter = 0
        self.owner = self.user('super_admin')
        self.admin = self.user('admin', self.a)
        self.members = {}
        for role in ['advocate', 'paralegal', 'client']:
            self.members[role] = [self.user(role, branch) for branch in [self.a, self.b, None]]
        self.client.force_authenticate(self.owner)

    def user(self, role, branch=None, firm=None):
        self.counter += 1
        firm = firm or self.firm
        user = CustomUser.objects.create_user(username=f'user{self.counter}', email=f'u{self.counter}@example.test',
            user_type=role, firm=firm, phone_number=f'9000000{self.counter:03}')
        UserFirmRole.objects.filter(user=user, firm=firm).update(branch=branch)
        return user

    def ids(self, role, branch=None):
        response = self.client.get(reverse('user-list'), {'user_type': role, **({'branch': branch} if branch else {})})
        self.assertEqual(response.status_code, 200, response.data)
        return {item['id'] for item in response.data['results']}

    def test_owner_sees_all_own_firm_users_and_branch_filters_match_memberships(self):
        for role, members in self.members.items():
            self.user(role, firm=self.other)
            self.assertEqual(self.ids(role), {str(user.pk) for user in members})
            self.assertEqual(self.ids(role, str(self.a.pk)), {str(members[0].pk)})
            self.assertEqual(self.ids(role, 'unassigned'), {str(members[2].pk)})

    def test_admin_sees_only_own_branch_and_cannot_bypass_via_query_or_detail(self):
        self.client.force_authenticate(self.admin)
        for role, members in self.members.items():
            self.assertEqual(self.ids(role), {str(members[0].pk)})
            self.assertEqual(self.ids(role, str(self.b.pk)), set())
            self.assertEqual(self.ids(role, 'unassigned'), set())
            for outside in members[1:]:
                self.assertEqual(self.client.get(reverse('user-detail', args=[outside.pk])).status_code, 403)
                self.assertEqual(self.client.patch(reverse('user-detail', args=[outside.pk]), {'first_name': 'Changed'}).status_code, 403)
        own = self.members['advocate'][0]
        self.assertEqual(self.client.patch(reverse('user-detail', args=[own.pk]), {'branch': str(self.b.pk)}, format='json').status_code, 403)
        discovery = self.client.get('/api/users/all_advocates/')
        self.assertEqual(discovery.status_code, 200, discovery.data)
        self.assertEqual({item['id'] for item in discovery.data['results']}, {str(own.pk)})
        switch = self.client.post('/api/users/switch_firm/', {'firm_id': str(self.firm.pk), 'branch_id': str(self.b.pk)}, format='json')
        self.assertEqual(switch.status_code, 403, switch.data)
        self.assertEqual(UserFirmRole.objects.get(user=self.admin, firm=self.firm).branch_id, self.a.pk)
        self.assertEqual(self.client.get(reverse('branch-admins', args=[self.b.pk])).status_code, 404)
        branches = self.client.get(reverse('branch-list'))
        self.assertEqual({row['id'] for row in branches.data['results']}, {str(self.a.pk)})

    def test_unassigned_admin_does_not_see_unassigned_team(self):
        user = self.user('admin')
        self.client.force_authenticate(user)
        self.assertEqual(self.ids('client'), set())
        self.assertEqual(self.client.get(reverse('user-detail', args=[user.pk])).status_code, 200)

    def test_owner_can_assign_unassigned_users_and_branch_lists_update(self):
        for role, members in self.members.items():
            response = self.client.patch(reverse('user-detail', args=[members[2].pk]), {'branch': str(self.a.pk)}, format='json')
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual(self.ids(role, str(self.a.pk)), {str(members[0].pk), str(members[2].pk)})
            self.assertEqual(self.ids(role, 'unassigned'), set())

    def test_membership_role_is_used_even_when_another_firm_is_active(self):
        multi = self.user('client', firm=self.other)
        UserFirmRole.objects.create(user=multi, firm=self.firm, branch=self.a, user_type='advocate')
        self.assertIn(str(multi.pk), self.ids('advocate', str(self.a.pk)))
        self.assertNotIn(str(multi.pk), self.ids('client'))

    def test_admin_created_users_inherit_admin_branch(self):
        self.client.force_authenticate(self.admin)
        with patch('subscriptions.utils.can_add_user', return_value=(True, '', False)), patch('accounts.views.send_notification_email', return_value=True):
            response = self.client.post(reverse('user-add_user'), {'user_type': 'advocate', 'first_name': 'New', 'last_name': 'User', 'email': 'new@example.test', 'phone_number': '9111111111', 'password': 'Password123!', 'branch_id': str(self.b.pk)}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        member = CustomUser.objects.get(email='new@example.test')
        self.assertEqual(UserFirmRole.objects.get(user=member, firm=self.firm).branch_id, self.a.pk)

    def test_platform_owner_firm_directory_includes_direct_and_active_memberships(self):
        platform_owner = CustomUser.objects.create_user(
            username='platform', user_type='platform_owner', phone_number='9000000999',
        )
        shared = self.user('client', firm=self.other)
        UserFirmRole.objects.create(user=shared, firm=self.firm, branch=self.a, user_type='advocate')
        unrelated = self.user('advocate', firm=self.other)
        inactive = self.user('client', firm=self.other)
        UserFirmRole.objects.create(user=inactive, firm=self.firm, user_type='client', is_active=False)
        legacy = self.members['client'][0]
        UserFirmRole.objects.filter(user=legacy, firm=self.firm).delete()
        self.client.force_authenticate(platform_owner)
        url = reverse('user-list')
        params = {'associated_firm': str(self.firm.pk)}
        response = self.client.get(url, params)
        self.assertEqual(response.status_code, 200, response.data)
        ids = {row['id'] for row in response.data['results']}
        self.assertIn(str(legacy.pk), ids)
        self.assertIn(str(shared.pk), ids)
        self.assertNotIn(str(unrelated.pk), ids)
        self.assertNotIn(str(inactive.pk), ids)
        advocates = self.client.get(url, {**params, 'user_type': 'advocate'})
        self.assertIn(str(shared.pk), {row['id'] for row in advocates.data['results']})
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get(url, params).status_code, 403)

    def test_inactive_memberships_and_invalid_branch_are_not_exposed(self):
        user = self.members['client'][0]
        UserFirmRole.objects.filter(user=user, firm=self.firm).update(is_active=False)
        self.assertNotIn(str(user.pk), self.ids('client'))
        self.assertEqual(self.client.get(reverse('user-list'), {'branch': 'invalid'}).status_code, 400)
